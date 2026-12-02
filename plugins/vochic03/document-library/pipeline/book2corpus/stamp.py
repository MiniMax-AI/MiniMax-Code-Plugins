"""The stamp a reader carries: what it was built from.

A reader that cannot say what it was built from cannot be checked: the
gate has to be able to tell a reader made from this index from one made
from the index before it.  The stamp is two hashes: the index the reader
shows, and the tool that built it.

The tool hash covers the code that can change a reader and nothing else.
It used to cover every module of the package, so a change to the term
tokeniser - a change no reader depends on - invalidated all forty-two
readers and forced the whole corpus to be rebuilt.  The closure is now
walked from the two builders with a static read of their imports.

A walk that cannot be trusted falls back to the whole package: a hash
that is too wide costs a rebuild, a hash that is too narrow ships a
stale reader.  The files the hash covers are written into the stamp, so
a mismatch can be explained instead of guessed at.
"""
import ast
import hashlib
import os
import re

NEWLINE = chr(10)

STAMP_RE = re.compile(
    r'<meta name="build-stamp" content="index=([a-f0-9]*);tool=([a-f0-9]*)'
    r'(?:;files=([^"]*))?">')

# the builders whose readers carry the stamp
BUILDERS = ("md_corpus2html.py", "render_machine_reader.py")

# the files a builder reads that an import walk cannot see
EXTRA_DIRS = (("book2corpus", "templates"),)


def sha256_file(path):
    """The hash of a file."""
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def index_hash(corpus_root, book):
    """The hash of the index slice this book shows."""
    path = os.path.join(corpus_root, "index", "slices", "%s.json" % book)
    if not os.path.exists(path):
        return ""
    return sha256_file(path)


def _module_file(root, name):
    """The file of a module, or nothing when there is no such file."""
    parts = name.split(".")
    if parts[0] != "book2corpus":
        return None
    if len(parts) == 1:
        candidate = os.path.join(root, "book2corpus", "__init__.py")
        return candidate if os.path.exists(candidate) else None
    candidate = os.path.join(root, *parts) + ".py"
    if os.path.exists(candidate):
        return candidate
    candidate = os.path.join(root, *parts, "__init__.py")
    return candidate if os.path.exists(candidate) else None


def _imports_of(path):
    """The package modules a file imports, and whether it hides one."""
    with open(path, encoding="utf-8") as fh:
        tree = ast.parse(fh.read(), filename=path)
    names = set()
    hidden = False
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                head = alias.name.split(".")[0]
                if head == "book2corpus":
                    names.add((alias.name, True))
                elif head in ("importlib", "imp"):
                    hidden = True
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                base = "book2corpus"
                if node.module:
                    base = base + "." + node.module
                names.add((base, True))
                for alias in node.names:
                    names.add((base + "." + alias.name, False))
                continue
            module = node.module or ""
            head = module.split(".")[0]
            if head == "book2corpus":
                names.add((module, True))
                for alias in node.names:
                    names.add((module + "." + alias.name, False))
            elif head in ("importlib", "imp"):
                hidden = True
    return names, hidden


def _resolve(root, name, exact):
    """The file of a module.

    An import of a name that is not a module - a constant, a function -
    resolves to the module that holds it.  An import of a module that does
    not exist does not resolve at all: the walk fails and the wide hash is
    used instead.
    """
    if exact:
        return _module_file(root, name), True
    parts = name.split(".")
    while len(parts) > 1:
        path = _module_file(root, ".".join(parts))
        if path:
            return path, True
        parts = parts[:-1]
    return None, False


def tool_files(root):
    """The files whose content can change a reader, and why the walk failed."""
    queue = []
    for name in BUILDERS:
        path = os.path.join(root, "scripts", name)
        if os.path.exists(path):
            queue.append(path)
    files = set()
    while queue:
        path = queue.pop()
        if path in files:
            continue
        files.add(path)
        names, hidden = _imports_of(path)
        if hidden:
            return None, ("a dynamic import hides a dependency of %s"
                         % os.path.relpath(path, root))
        for name, exact in names:
            target, ok = _resolve(root, name, exact)
            if not ok:
                return None, ("the import %s of %s cannot be resolved"
                              % (name, os.path.relpath(path, root)))
            queue.append(target)
    for folder, name in EXTRA_DIRS:
        directory = os.path.join(root, folder, name)
        if os.path.isdir(directory):
            for entry in sorted(os.listdir(directory)):
                files.add(os.path.join(directory, entry))
    return sorted(files), None


def whole_package(root):
    """Every file of the package: the safe direction when the walk is unsure."""
    files = set()
    package = os.path.join(root, "book2corpus")
    if os.path.isdir(package):
        for name in sorted(os.listdir(package)):
            if name.endswith(".py"):
                files.add(os.path.join(package, name))
    for name in BUILDERS:
        path = os.path.join(root, "scripts", name)
        if os.path.exists(path):
            files.add(path)
    for folder, name in EXTRA_DIRS:
        directory = os.path.join(root, folder, name)
        if os.path.isdir(directory):
            for entry in sorted(os.listdir(directory)):
                files.add(os.path.join(directory, entry))
    return sorted(files)


def tool_state(root):
    """The hash of the tool that builds the readers, and the files it covers."""
    files, problem = tool_files(root)
    if files is None:
        files = whole_package(root)
    names = sorted(os.path.relpath(path, root) for path in files)
    parts = [name + ":" + sha256_file(os.path.join(root, name)) for name in names]
    digest = hashlib.sha256(NEWLINE.join(parts).encode("utf-8")).hexdigest()
    return {"hash": digest, "files": names, "problem": problem}


def tool_hash(root):
    """The hash of the tool that builds the readers."""
    return tool_state(root)["hash"]


def stamp_html(html, index, tool, files=()):
    """The reader carries the stamp of what it was built from."""
    stamp = ('<meta name="build-stamp" content="index=%s;tool=%s;files=%s">'
             % (index, tool, ",".join(files)))
    if "</head>" in html:
        return html.replace("</head>", stamp + NEWLINE + "</head>", 1)
    return stamp + NEWLINE + html


def read_stamp(html):
    """The stamp in a reader, or nothing when it carries none."""
    found = STAMP_RE.search(html or "")
    if not found:
        return None
    files = found.group(3) or ""
    return {"index": found.group(1), "tool": found.group(2),
            "files": [name for name in files.split(",") if name]}