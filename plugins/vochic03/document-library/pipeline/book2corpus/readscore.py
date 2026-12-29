"""book2corpus/readscore.py - the agreement of two readers over a set of forms.

The statistics live here so that they can be tested against a reference and
not only used once.  Two of them: the Cohen kappa over the class a reader
gives a form, and the adjusted Rand index over the two partitions of the books.

The degenerate cases matter and are easy to get wrong: when the two readers
put every book in one group, or in one group each, the formula divides by
zero.  The index is not defined there, and by convention it is 1 when the two
partitions agree in that trivial way.
"""
import collections


def choose2(n):
    """The number of pairs in n things."""
    return n * (n - 1) / 2.0


def cohen_kappa(pairs):
    """The chance-corrected agreement of two raters over a list of pairs.

    None when the raters agree on everything by chance, which is the case
    where the index cannot be read.
    """
    n = len(pairs)
    if not n:
        return None
    observed = sum(1 for left, right in pairs if left == right) / float(n)
    left = collections.Counter(a for a, _ in pairs)
    right = collections.Counter(b for _, b in pairs)
    expected = sum((left[k] / float(n)) * (right.get(k, 0) / float(n))
                   for k in left)
    if expected >= 1.0:
        return None
    return (observed - expected) / (1.0 - expected)


def adjusted_rand(left, right):
    """The adjusted Rand index of two partitions of the same things.

    left and right map each thing to the group it is in.  The index is the
    Hubert and Arabie one: (index - expected) / (maximum - expected), with
    the expected value the chance agreement and the maximum the agreement
    of the two partitions taken together.
    """
    items = set(left) & set(right)
    n = len(items)
    if n < 2:
        return None
    left_groups = collections.defaultdict(set)
    right_groups = collections.defaultdict(set)
    for item in left:
        if item in items:
            left_groups[left[item]].add(item)
    for item in right:
        if item in items:
            right_groups[right[item]].add(item)
    index = sum(choose2(len(left_groups[g] & right_groups[h]))
                for g in left_groups for h in right_groups)
    sa = sum(choose2(len(v)) for v in left_groups.values())
    sb = sum(choose2(len(v)) for v in right_groups.values())
    total = choose2(n)
    if total == 0:
        return None
    expected = sa * sb / total
    maximum = 0.5 * (sa + sb)
    if maximum == expected:
        # both partitions are trivial: they agree, and the index cannot be
        # read from the formula
        return 1.0 if sa == sb else None
    return (index - expected) / (maximum - expected)


def groups_of(row):
    """The groups a reader gave, as a list of lists of book keys."""
    out = []
    for group in row.get("groups") or []:
        members = [book for book in group if isinstance(book, str)]
        if members:
            out.append(sorted(members))
    return out


def unplaced_of(row):
    """The books a reader called unplaced, with the reason."""
    books = {}
    for item in row.get("unplaced") or []:
        if isinstance(item, dict):
            name = item.get("book")
            reason = item.get("reason")
        else:
            name = item
            reason = None
        if name:
            books[name] = reason
    return books


def class_of(row):
    """The class a reader gave a form: merged, split-into-two, split, unclear.

    The class counts the groups among the books the reader placed: an
    unplaced book is not a sense and does not enter the class.
    """
    stated = row.get("class")
    if stated:
        return stated
    groups = groups_of(row)
    if row.get("verdict") == "unclear":
        return "unclear"
    if len(groups) == 1:
        return "merged"
    if len(groups) == 2:
        return "split-into-two"
    if len(groups) > 2:
        return "split"
    return "unclear"


def kappa_interval(pairs, draws=2000, seed=20261128):
    """The interval of a kappa, by the bootstrap over the forms.

    The forms are resampled with replacement and the kappa is computed
    over each draw, and the 2.5th and 97.5th percentiles are the
    interval.  The seed is fixed, so the interval is the same on every
    run.
    """
    import random
    if len(pairs) < 2:
        return (None, None)
    rng = random.Random(seed)
    values = []
    size = len(pairs)
    for _ in range(draws):
        sample = [pairs[rng.randrange(size)] for _ in range(size)]
        value = cohen_kappa(sample)
        if value is not None:
            values.append(value)
    if not values:
        return (None, None)
    values.sort()
    low = values[int(0.025 * (len(values) - 1))]
    high = values[int(0.975 * (len(values) - 1))]
    return (round(low, 4), round(high, 4))
