"""Which picture is whose: an assignment, not a run of passes.

A page holds a few figures and a few pictures, and the right answer is not
one figure at a time.  Two figures can want the same picture, and a pass
that gives the picture to whichever figure it meets first is not a rule,
it is a race - and the order of the figures is the order of the notes, not
the order of the evidence.

So the claims are written into a matrix, one row per figure and one column
per picture on that page, each claim worth its tier and its score, and the
best whole assignment of the matrix is taken.

Then every match is asked the harder question: what was it worth against
the best alternative?  Forbidding the match and settling the page again
says what the page would look like without it.  A match whose alternative
is nearly as good is not a match, it is a coin toss, and a coin toss is
left unclaimed - the reader is told a picture is there and not told which.
Exact ties are left unclaimed too.

The solver is the Hungarian algorithm for the assignment problem, written
out here so that the build needs nothing but the standard library.  A page
is small, a book is very many pages, and the whole thing costs nothing.
"""

INFINITY = float("inf")
# a weight this low is a weight that is never wanted
FORBID = 1e9


def hungarian(cost):
    """The cheapest assignment of rows to columns; rows <= columns.

    Returns the column index of every row, in row order.  The algorithm is
    the usual one: a potential for every row and every column, and the
    shortest augmenting path for each row in turn.  Ties go to the lowest
    column index, so the answer does not depend on anything but the
    matrix.
    """
    rows = len(cost)
    if not rows:
        return []
    columns = len(cost[0])
    u = [0.0] * (rows + 1)
    v = [0.0] * (columns + 1)
    p = [0] * (columns + 1)        # the row in each column
    way = [0] * (columns + 1)       # how the column was reached
    for i in range(1, rows + 1):
        p[0] = i
        j0 = 0
        minv = [INFINITY] * (columns + 1)
        used = [False] * (columns + 1)
        while True:
            used[j0] = True
            i0 = p[j0]
            delta = INFINITY
            j1 = 0
            for j in range(1, columns + 1):
                if used[j]:
                    continue
                cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
                if cur < minv[j]:
                    minv[j] = cur
                    way[j] = j0
                if minv[j] < delta:
                    delta = minv[j]
                    j1 = j
            for j in range(columns + 1):
                if used[j]:
                    u[p[j]] += delta
                    v[j] -= delta
                else:
                    minv[j] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while True:
            j1 = way[j0]
            p[j0] = p[j1]
            j0 = j1
            if j0 == 0:
                break
    out = [-1] * rows
    for j in range(1, columns + 1):
        if p[j]:
            out[p[j] - 1] = j - 1
    return out


def solve(weights):
    """The best assignment of a weight matrix; the column of every row."""
    cost = [[-w for w in row] for row in weights]
    return hungarian(cost)


def _total(weights, chosen):
    total = 0.0
    for row, column in enumerate(chosen):
        if column >= 0:
            total += weights[row][column]
    return total


def match_page(rows, columns, edge, tier_rank, tier_step, margin):
    """The claims of a page, settled.

    rows and columns are the figures and the pictures of one page, in a
    canonical order.  edge(row, column) returns (tier, score) when the row
    claims that column, and None when it does not.

    The tiers are ordered by strength of evidence, not by how often they
    happen to be right: a tier is worth tier_step, and the score inside
    it is worth one, so a tier always beats a better score in a weaker
    tier.  Every row also gets a column of its own, worth nothing, which
    is how a figure ends up with no picture at all.

    Returns a dict: row index -> what was found for that row, whether the
    claim was accepted or refused.
    """
    count = len(rows)
    width = len(columns)
    if not count or not width:
        return {}
    weights = []
    claims = {}
    for i, row in enumerate(rows):
        line = []
        for j, column in enumerate(columns):
            found = edge(row, column)
            if found is None:
                line.append(-FORBID)
            else:
                tier, score = found
                line.append(tier_rank.get(tier, 0) * tier_step + score)
                claims[(i, j)] = found
        # the column of its own: the figure is left without a picture
        line.extend([0.0 if k == i else -FORBID for k in range(count)])
        weights.append(line)

    chosen = solve(weights)
    best = _total(weights, chosen)

    # a row with one claim, on a column no other row claims, loses nothing
    # but the claim itself: the margin is known without settling the page
    # again, and the page is not settled again for nothing
    claimants = {}
    rows_claiming = {}
    for (i, j) in claims:
        claimants.setdefault(j, []).append(i)
        rows_claiming[i] = rows_claiming.get(i, 0) + 1

    out = {}
    for i, j in enumerate(chosen):
        if j < 0 or j >= width or (i, j) not in claims:
            continue
        weight = weights[i][j]
        rival = None
        if len(claimants.get(j, [])) == 1 and rows_claiming.get(i, 0) == 1:
            loss = weight
        else:
            saved = weights[i][j]
            weights[i][j] = -FORBID
            other = solve(weights)
            weights[i][j] = saved
            loss = best - _total(weights, other)
            if 0 <= other[i] < width and (i, other[i]) in claims:
                rival = other[i]
        tier, score = claims[(i, j)]
        out[i] = {"column": j, "tier": tier, "score": score,
                  "margin": loss, "accepted": loss >= margin, "rival": rival}
    return out