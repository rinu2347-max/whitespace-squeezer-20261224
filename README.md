# Whitespace Squeezer

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/rinu2347-max/whitespace-squeezer-20261224/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/rinu2347-max/whitespace-squeezer-20261224/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)


Fastest Node 22 whitespace normalizer. Standard library only, no network,
deterministic.

## Interface

```
node main.js <path-to-utf8-text-file>
```

- Exactly one command-line argument: the path to a UTF-8 text file
  (0 bytes to 50 MB, line endings already normalized to `\n`).
- The normalized text is written to **standard output** as exact bytes;
  exit code is `0`. Nothing is written to stderr on success.
- Every run of consecutive **spaces or tabs** collapses to a single space.
- Each line is trimmed: no leading or trailing space/tab remains.
- Empty lines stay empty. The line structure is unchanged: newlines are
  neither added nor removed, and no trailing newline is added when the
  input lacks one.

`node index.js <file>` is an equivalent alternate entry point.

### What counts as whitespace

Only U+0020 SPACE and U+0009 TAB, per the brief's wording ("spaces or
tabs"). Every other character is ordinary data and passes through
byte-for-byte unchanged, including Unicode spaces (U+00A0 NO-BREAK SPACE,
U+2003 EM SPACE, U+3000 IDEOGRAPHIC SPACE, U+2009, U+202F, ...), line /
paragraph separators (U+2028/U+2029), a BOM (U+FEFF), and control
characters (`\r`, `\v`, `\f`, NUL). The test suite pins this down
explicitly.

Example:

```
$ printf '  hello\t\tworld  \n\n  foo   bar' > demo.txt
$ node main.js demo.txt | od -c
0000000   h   e   l   l   o       w   o   r   d  \n  \n   f   o   o
0000020   b   a   r
```

## How it works

The program processes **raw bytes, not decoded strings**. In UTF-8 the
bytes `0x20`, `0x09` and `0x0A` can only represent space, tab and newline
(every byte of a multi-byte sequence is `>= 0xC2` for lead bytes and
`0x80–0xBF` for continuations), so byte processing is exact, needs no
decode/encode pass, and preserves the input encoding byte-for-byte.

Three strategies, chosen by sampling three 32 KiB windows
(start/middle/end) of inputs >= 1 MiB; smaller inputs use strategy 1
directly:

1. **Byte loop (default).** One in-place pass over the read buffer with
   read/write pointers (`write <= read`, so no second allocation). A
   *pending-space* flag defers emitting a collapsed space until a
   non-whitespace byte proves it is interior, which makes leading and
   trailing trim free. Fastest on prose, messy text, short lines and
   Unicode text.
2. **Bulk copy.** When sampled non-whitespace runs average >= 32 bytes,
   runs are located with `Buffer.indexOf` (memchr) and moved with
   `copyWithin` (memmove). Next-occurrence positions are cached, keeping
   the scan O(n) even when a byte (e.g. tab) is absent or rare — naively
   re-searching for an absent byte per run is quadratic. If runs turn
   short for a sustained stretch it falls back to the byte loop
   mid-stream, so a misleading sample costs little.
3. **Regex.** When every sampled window is whitespace-dominated
   (>= 70% space/tab, runs averaging >= 40 bytes) and overall >= 80%
   space/tab in runs averaging >= 50 bytes, V8's regex engine collapses
   runs faster than any per-byte loop. Latin-1 gives an exact
   one-byte-per-char mapping, so this path is also byte-preserving:
   `replace(/[ \t]+/g, ' ')` then `replace(/^ | $/gm, '')`.

Thresholds are measured crossovers, not guesses. Alternatives benchmarked
and rejected: two-pass regex on UTF-8 strings (5–20x slower on prose /
messy / short lines, only wins on whitespace floods), split-lines +
map + join (slowest), a prev-byte state machine (slower than
pending-space), `Uint8Array` view indexing (slower than `Buffer`
indexing here), and `fs.writeSync(1, ...)` (no difference vs
`process.stdout.write`).

## Benchmark

End-to-end through the real interface (`node bench.js 20 5`, process
startup included, output verified against a naive reference per corpus;
Node v24.22.1 on a shared-CPU VM — the code uses no APIs newer than
Node 22):

| corpus            | in      | out     | best    | median  | throughput |
|-------------------|---------|---------|---------|---------|------------|
| prose             | 20.0MiB | 20.0MiB | 255.1ms | 271.6ms | 78 MiB/s   |
| messy             | 20.0MiB | 14.7MiB | 216.1ms | 219.2ms | 93 MiB/s   |
| whitespace-heavy  | 20.0MiB |  0.2MiB | 169.4ms | 171.8ms | 118 MiB/s  |
| long-lines        | 20.0MiB | 20.0MiB | 137.9ms | 143.2ms | 145 MiB/s  |
| short-lines       | 20.0MiB | 10.9MiB | 200.1ms | 203.9ms | 100 MiB/s  |
| unicode           | 20.0MiB | 17.6MiB | 226.0ms | 231.9ms | 88 MiB/s   |
| all-whitespace    | 20.0MiB |  0.0MiB | 146.2ms | 150.2ms | 137 MiB/s  |
| no-whitespace     | 20.0MiB | 20.0MiB | 152.6ms | 157.6ms | 131 MiB/s  |

In-process strategy comparison (8 MiB, best of 3, transform only):
byte loop 21–25 ms on prose/messy/short-lines/Unicode vs 113–499 ms for
the regex and bulk alternatives on those corpora; bulk copy 0.7–5 ms on
long-run corpora vs ~27 ms byte loop; regex 7–13 ms on
whitespace-flood corpora vs 14–19 ms byte loop. Node process startup
(~80 ms on this VM) is a fixed cost shared by every entrant and is
included in the end-to-end table above.

Reproduce: `node bench.js [sizeMiB] [runs]`

## Tests

```
node --test     # or: npm test
```

92 tests, all end-to-end through the real CLI (`node main.js <file>`,
stdout compared byte-for-byte, exit code and empty stderr asserted):
empty/degenerate inputs, collapsing, trimming, exact line-structure
preservation (including no added trailing newline), punctuation,
Unicode text (combining marks, astral plane, RTL), Unicode whitespace
preserved verbatim, control characters, long runs/lines, a deterministic
pseudo-random cross-check against an independent naive reference, and
multi-MB inputs that force each internal strategy (bulk-copy, regex,
bulk fallback on heterogeneous input) through the CLI.

## Files

- `main.js` — the program (canonical entry point)
- `index.js` — alternate entry point, identical behavior
- `bench.js` — end-to-end benchmark with output verification
- `test/squeeze.test.js` — test suite (`node --test`)
- `package.json` — `npm start` / `npm test` / `npm run bench`, Node >= 22

## License

MIT — see [LICENSE](LICENSE).
