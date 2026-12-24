'use strict';
/**
 * End-to-end tests: run the real CLI (`node main.js <file>`) exactly as the
 * brief specifies — one argument, normalized bytes on stdout, exit code 0 —
 * and compare stdout byte-for-byte.
 *
 * Spec recap (make.fun brief):
 *   - input: UTF-8 text file, 0 bytes to 50 MB, line endings already \n
 *   - every run of consecutive spaces or tabs collapses to a single space
 *   - each line is trimmed (no leading/trailing whitespace)
 *   - empty lines stay empty; newlines are neither added nor removed;
 *     no trailing newline is added when the input lacks one
 * Only U+0020 SPACE and U+0009 TAB are whitespace for this task. Every other
 * character — including Unicode spaces such as U+00A0, U+2003, U+3000 and
 * control characters such as \r, \v, \f — is ordinary data and must pass
 * through unchanged.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAIN = path.join(__dirname, '..', 'main.js');
const INDEX = path.join(__dirname, '..', 'index.js');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitespace-squeezer-'));
let counter = 0;

function runCli(input, entry = MAIN) {
  const file = path.join(tmpDir, `case-${counter++}.txt`);
  fs.writeFileSync(file, input);
  const res = spawnSync(process.execPath, [entry, file], {
    maxBuffer: 128 * 1024 * 1024,
  });
  assert.equal(res.status, 0, `exit code (stderr: ${res.stderr})`);
  assert.equal(res.stderr.length, 0, 'nothing on stderr');
  return res.stdout; // Buffer
}

function check(input, expected) {
  const out = runCli(Buffer.from(input, 'utf8'));
  assert.deepEqual(out, Buffer.from(expected, 'utf8'),
    `input ${JSON.stringify(input)}`);
}

// [input, expected] — expected written by hand from the brief.
const CASES = [
  // Empty / degenerate inputs
  ['', ''],
  ['\n', '\n'],
  ['\n\n\n', '\n\n\n'],
  ['a', 'a'],
  [' ', ''],
  ['   ', ''],
  ['\t', ''],
  [' \t \t ', ''],
  [' \n', '\n'],
  ['\n ', '\n'],
  ['  \n  \n  ', '\n\n'],
  ['\t\n\t\n\t', '\n\n'],

  // Basic collapsing
  ['a b', 'a b'],
  ['a  b', 'a b'],
  ['a   b   c', 'a b c'],
  ['a\tb', 'a b'],
  ['a\t\tb', 'a b'],
  ['a \t b', 'a b'],
  ['a\t \t\t b', 'a b'],
  ['hello     world', 'hello world'],
  ['one\ttwo\tthree', 'one two three'],
  ['a b c d e f', 'a b c d e f'],

  // Trimming
  ['  hello', 'hello'],
  ['hello  ', 'hello'],
  ['  hello  ', 'hello'],
  ['\thello\t', 'hello'],
  [' \t hello world \t ', 'hello world'],

  // Line structure preserved exactly
  ['a\nb', 'a\nb'],
  ['a\nb\n', 'a\nb\n'],
  ['a\n\nb', 'a\n\nb'],
  ['a\n\n\nb\n\n', 'a\n\n\nb\n\n'],
  ['  a  \n  b  ', 'a\nb'],
  ['  a  \n  b  \n', 'a\nb\n'],
  ['a  b\nc\td\ne', 'a b\nc d\ne'],
  ['\n  a\n\n  b  \n\n', '\na\n\nb\n\n'],
  ['word', 'word'],               // no trailing newline added
  ['word\n', 'word\n'],           // existing one kept, none added
  ['   \n   ', '\n'],              // whitespace-only lines -> empty
  ['a\n   \nb', 'a\n\nb'],
  ['a\n\t\t\nb\n', 'a\n\nb\n'],

  // Punctuation / digits / symbols are data
  ['  a,b.  c;d  ', 'a,b. c;d'],
  ['1  2\t3', '1 2 3'],
  ['!@#  $%^', '!@# $%^'],
  ['a  -  b', 'a - b'],
  ['"quoted  text"', '"quoted text"'],

  // Unicode text passes through; only space/tab collapse
  ['héllo   wörld', 'héllo wörld'],
  ['  日本語\t\tテスト  ', '日本語 テスト'],
  ['emoji  😀\t🎉  end', 'emoji 😀 🎉 end'],
  ['café\u0301  x', 'café\u0301 x'],        // combining accent kept
  ['\u{1F600}  \u{1F601}', '\u{1F600} \u{1F601}'], // astral plane
  ['  Ωμέγα\tαλφα  ', 'Ωμέγα αλφα'],
  ['שלום   עולם', 'שלום עולם'],              // RTL text untouched
  ['a\u200Db', 'a\u200Db'],                  // zero-width joiner kept

  // Unicode whitespace is NOT space/tab: preserved verbatim, not trimmed,
  // not collapsed. This is the brief's exact wording ("spaces or tabs").
  ['a\u00A0\u00A0b', 'a\u00A0\u00A0b'],      // no-break space
  ['\u00A0a\u00A0', '\u00A0a\u00A0'],
  ['a\u2003\u2003b', 'a\u2003\u2003b'],      // em space
  ['a\u3000b', 'a\u3000b'],                  // ideographic space
  ['a\u2009b', 'a\u2009b'],                  // thin space
  ['a\u202Fb', 'a\u202Fb'],                  // narrow no-break space
  ['a\u2007b', 'a\u2007b'],                  // figure space
  ['a\u1680b', 'a\u1680b'],                  // ogham space mark
  ['a\u2000\u2001\u2002b', 'a\u2000\u2001\u2002b'],
  [' \u00A0 ', '\u00A0'],                    // real spaces around it trim
  ['a  \u00A0  b', 'a \u00A0 b'],            // runs beside it collapse
  ['a\u2028b', 'a\u2028b'],                  // line separator: data
  ['a\u2029b', 'a\u2029b'],                  // paragraph separator: data
  ['a\uFEFFb', 'a\uFEFFb'],                  // BOM / ZWNBSP mid-text: data
  ['\uFEFF  a', '\uFEFF a'],                 // leading BOM kept, run -> 1

  // Other control characters are data (input line endings are already \n,
  // so \r should not occur; if it does it is not space/tab/newline).
  ['a\rb', 'a\rb'],
  ['a\r\nb', 'a\r\nb'],
  ['a\vb', 'a\vb'],                          // vertical tab
  ['a\fb', 'a\fb'],                          // form feed
  ['a\u0000b', 'a\u0000b'],                  // NUL byte
  ['  \u0000  ', '\u0000'],
  ['a\u007Fb', 'a\u007Fb'],                  // DEL

  // Long runs and long lines
  ['a' + ' '.repeat(1000) + 'b', 'a b'],
  [' '.repeat(1000) + 'a' + '\t'.repeat(1000), 'a'],
  ['x'.repeat(10000), 'x'.repeat(10000)],
  [('word '.repeat(2000)).trimEnd(), 'word '.repeat(1999) + 'word'],
  ['  ' + 'y'.repeat(5000) + '  \n' + 'z'.repeat(5000),
   'y'.repeat(5000) + '\n' + 'z'.repeat(5000)],
];

for (const [input, expected] of CASES) {
  test(`case ${JSON.stringify(input.slice(0, 40))}`, () => check(input, expected));
}

test('index.js entry point behaves identically', () => {
  const out = runCli(Buffer.from('  a\t\tb  \n c ', 'utf8'), INDEX);
  assert.deepEqual(out, Buffer.from('a b\nc', 'utf8'));
});

test('reference cross-check on generated pseudo-random inputs', () => {
  // Independent, deliberately naive reference implementation.
  const reference = (s) => s.split('\n')
    .map((line) => line.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '')
      .replace(/[ \t]+/g, ' '))
    .join('\n');
  // Deterministic LCG so failures reproduce.
  let seed = 0x2545f491;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const alphabet = ['a', 'b', 'xy', ' ', '\t', '\n', 'é', '日', '\u00A0',
    '😀', '.', '  ', '\t\t', ' \t '];
  for (let trial = 0; trial < 60; trial++) {
    const len = Math.floor(rnd() * 400);
    let s = '';
    for (let i = 0; i < len; i++) {
      s += alphabet[Math.floor(rnd() * alphabet.length)];
    }
    check(s, reference(s));
  }
});

test('large input (approx. 12 MB) matches reference', () => {
  const line = '   the   quick\t\tbrown fox\t jumps    over the\tlazy dog   \n';
  const input = line.repeat(Math.ceil((12 * 1024 * 1024) / line.length));
  const expected = 'the quick brown fox jumps over the lazy dog\n'
    .repeat(Math.ceil((12 * 1024 * 1024) / line.length));
  const out = runCli(Buffer.from(input, 'utf8'));
  assert.deepEqual(out, Buffer.from(expected, 'utf8'));
});

test('input with no newline at all, whitespace only, 1 MB', () => {
  const out = runCli(Buffer.from(' \t'.repeat(500000), 'utf8'));
  assert.equal(out.length, 0);
});

// Large inputs below exceed the 1 MiB sampling threshold, so each one
// exercises a different internal strategy (bulk-copy / regex / fallback)
// through the real CLI. Expected output is built independently per case.

test('large long-run input (bulk-copy strategy)', () => {
  const line = 'x'.repeat(5000) + '   ' + 'y'.repeat(5000) + '\t \n';
  const reps = 300; // ~3 MB
  const out = runCli(Buffer.from(line.repeat(reps), 'utf8'));
  const expected = ('x'.repeat(5000) + ' ' + 'y'.repeat(5000) + '\n')
    .repeat(reps);
  assert.deepEqual(out, Buffer.from(expected, 'utf8'));
});

test('large input with no whitespace at all (bulk, zero specials)', () => {
  const input = 'abcdefghij'.repeat(300000); // 3 MB, no space/tab/newline
  const out = runCli(Buffer.from(input, 'utf8'));
  assert.deepEqual(out, Buffer.from(input, 'utf8'));
});

test('large whitespace-dominated input (regex strategy)', () => {
  const line = ' '.repeat(400) + 'word' + '\t'.repeat(300) + 'next'
    + ' '.repeat(200) + '\n';
  const reps = 4000; // ~3.6 MB
  const out = runCli(Buffer.from(line.repeat(reps), 'utf8'));
  assert.deepEqual(out, Buffer.from('word next\n'.repeat(reps), 'utf8'));
});

test('large all-whitespace lines (regex strategy, empty output lines)', () => {
  const input = (' '.repeat(999) + '\n').repeat(3000); // ~3 MB
  const out = runCli(Buffer.from(input, 'utf8'));
  assert.deepEqual(out, Buffer.from('\n'.repeat(3000), 'utf8'));
});

test('heterogeneous large input: long runs then prose (bulk fallback)', () => {
  const longPart = ('x'.repeat(2000) + '\n').repeat(800); // ~1.6 MB
  const prosePart = '   the   quick\tbrown fox   \n'.repeat(60000);
  const out = runCli(Buffer.from(longPart + prosePart, 'utf8'));
  const expected = ('x'.repeat(2000) + '\n').repeat(800)
    + 'the quick brown fox\n'.repeat(60000);
  assert.deepEqual(out, Buffer.from(expected, 'utf8'));
});

test('heterogeneous large input: prose then whitespace flood', () => {
  const prosePart = 'the quick brown fox jumps over\n'.repeat(60000);
  const wsPart = (' '.repeat(500) + 'word' + ' '.repeat(500) + '\n')
    .repeat(3000);
  const out = runCli(Buffer.from(prosePart + wsPart, 'utf8'));
  const expected = 'the quick brown fox jumps over\n'.repeat(60000)
    + 'word\n'.repeat(3000);
  assert.deepEqual(out, Buffer.from(expected, 'utf8'));
});

test('large unicode input stays byte-exact', () => {
  const line = '  héllo\t\t日本語  😀\u00A0テスト   \n';
  const reps = 80000; // > 2 MB
  const out = runCli(Buffer.from(line.repeat(reps), 'utf8'));
  const expected = 'héllo 日本語 😀\u00A0テスト\n'.repeat(reps);
  assert.deepEqual(out, Buffer.from(expected, 'utf8'));
});

test('single very long line without trailing newline', () => {
  const input = '  ' + 'ab '.repeat(300000) + 'cd  ';
  const expected = 'ab '.repeat(300000) + 'cd';
  const out = runCli(Buffer.from(input, 'utf8'));
  assert.deepEqual(out, Buffer.from(expected, 'utf8'));
});
