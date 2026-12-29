#!/usr/bin/env python3
"""Drive a reader in a real browser and report what happened.

The reader's search, its jump, its filter and its progress bar are
JavaScript, and a screenshot cannot show whether they work.  This copies a
reader, adds a script that drives them, and asks a headless browser what
the result was.
"""
import json, os, re, subprocess, sys, tempfile

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

TEST = r"""
<script>
(function(){
  function fire(el, type){ el.dispatchEvent(new Event(type, {bubbles:true})); }
  function key(el, k){ el.dispatchEvent(new KeyboardEvent('keydown', {key:k, bubbles:true})); }
  var out = [];
  window.addEventListener('load', function(){
    setTimeout(function(){
      var s = document.getElementById('search');
      s.value = 'SEARCHWORD';
      fire(s, 'input');
      setTimeout(function(){
        var hits = document.querySelectorAll('#rhits .hit');
        out.push('search_hits=' + hits.length);
        var first = hits[0] ? hits[0].querySelector('b') : null;
        out.push('first_hit_label=' + (first ? first.textContent.trim().replace(/\s+/g,' ') : 'none'));
        var j = document.getElementById('parajump');
        j.value = '1';
        key(j, 'Enter');
        setTimeout(function(){
          out.push('jump_flashed=' + document.querySelectorAll('.flash').length);
          var n = document.getElementById('navfilter');
          n.value = 'glossary';
          fire(n, 'input');
          var shown = 0, hidden = 0;
          var chs = document.querySelectorAll('nav#sidebar details.chapter');
          for (var i = 0; i < chs.length; i++) {
            if (chs[i].classList.contains('hidden')) hidden++; else shown++;
          }
          out.push('filter_shown=' + shown);
          out.push('filter_hidden=' + hidden);
          window.scrollTo(0, document.documentElement.scrollHeight);
          fire(window, 'scroll');
          setTimeout(function(){
            out.push('progress=' + document.getElementById('progressbar').style.width);
            out.push('pages=' + document.querySelectorAll('section.page').length);
            out.push('figures=' + document.querySelectorAll('figure.figure').length);
            out.push('pictures=' + document.querySelectorAll('figure.figure img').length);
            out.push('disclosures=' + document.querySelectorAll('details.figaudit').length);
            var pics = document.querySelectorAll('figure.figure img');
            var f = pics.length ? pics[0] : null;
            if (f) {
              var fig = f.closest('figure.figure');
              var cap = fig ? fig.querySelector('figcaption') : null;
              out.push('caption_after_picture=' +
                (cap && (f.compareDocumentPosition(cap) & Node.DOCUMENT_POSITION_FOLLOWING) ? 'yes' : 'no'));
            } else {
              out.push('caption_after_picture=no picture to check');
            }
            document.title = 'RESULT ' + out.join(' | ');
          }, 500);
        }, 400);
      }, 600);
    }, 500);
  });
})();
</script>
"""


def main(argv):
    if not os.path.exists(CHROME):
        # a machine with no browser cannot run it; the check is not a
        # failure there, it is simply not available
        print("skipped: no Chrome at %s" % CHROME)
        return 0
    reader = argv[0] if argv else os.path.expanduser(
        "<library>/<document>/index.html")
    if not os.path.exists(reader):
        print("skipped: no reader at %s" % reader)
        return 0
    # the number of pictures the book declares, so that a check which
    # examined nothing cannot pass: the reader must show the pictures the
    # manifest says the book has
    expected = 0
    manifest = os.path.join(os.path.dirname(reader), "figures.json")
    if os.path.exists(manifest):
        with open(manifest, encoding="utf-8") as fh:
            data = json.load(fh)
        expected = len(data.get("figures") or [])
    work = tempfile.mkdtemp(prefix="reader-browser-")
    copy = os.path.join(work, "reader.html")
    html = open(reader, encoding="utf-8").read()
    # the word to search for comes from the book itself, so the check means
    # something on every book and not only on the ones that happen to
    # contain a common word
    word = ""
    title = re.search(r"<title>(.*?)</title>", html, re.S)
    if title:
        for candidate in re.findall(r"[A-Za-z]{8,}", title.group(1)):
            word = candidate.lower()
            break
    if not word:
        word = "the"
    html = html.replace("</body>", TEST.replace("SEARCHWORD", word) + "</body>", 1)
    with open(copy, "w", encoding="utf-8") as fh:
        fh.write(html)
    profile = os.path.join(work, "profile")
    result = subprocess.run(
        [CHROME, "--headless", "--disable-gpu", "--user-data-dir=" + profile,
         "--virtual-time-budget=15000", "--dump-dom", "file://" + copy],
        capture_output=True, text=True)
    match = re.search(r"<title>(.*?)</title>", result.stdout, re.S)
    if not match or not match.group(1).startswith("RESULT"):
        print("the reader did not answer; the browser said:")
        print(result.stdout[:400])
        print(result.stderr[:400])
        return 1
    print(match.group(1).replace(" | ", "\n"))
    # a check that examined nothing has proved nothing: the reader must
    # show the pictures the manifest declares
    found = re.search(r"pictures=(\d+)", match.group(1))
    pictures = int(found.group(1)) if found else 0
    if expected and pictures < expected:
        print("FAILED: the reader shows %d pictures and the manifest declares %d"
              % (pictures, expected))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
