'use strict';
/**
 * End-to-end benchmark: spawns `node main.js <file>` (the exact brief
 * interface, process startup included) over several ~20 MB corpora and
 * reports best/median wall time and throughput. Also verifies output
 * against a naive reference implementation once per corpus.
 *
 * Usage: node bench.js [sizeMB] [runs]
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SIZE = (Number(process.argv[2]) || 20) * 1024 * 1024;
const RUNS = Number(process.argv[3]) || 7;
const MAIN = path.join(__dirname, 'main.js');

const CORPORA = {
  prose: 'the quick brown fox jumps over the lazy dog near the river bank\n',
  messy: '   the   quick\t\tbrown   fox\t jumps    over  the\tlazy dog   \n',
  'whitespace-heavy': ' '.repeat(500) + 'word' + '\t'.repeat(200) + 'next'
    + ' '.repeat(300) + '\n',
  'long-lines': 'x'.repeat(10000) + '\n',
  'short-lines': '  a  b\tc  \n',
  unicode: 'héllo   wörld\t\t日本語 テスト  ünïcode  \n',
  'all-whitespace': ' '.repeat(999) + '\n',
  'no-whitespace': 'abcdefghij'.repeat(1000) + '\n',
};

const reference = (s) => s.split('\n')
  .map((l) => l.replace(/^[ \t]+|[ \t]+$/g, '').replace(/[ \t]+/g, ' '))
  .join('\n');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-bench-'));
console.log(`node ${process.version}  size=${(SIZE / 1048576).toFixed(0)}MiB  runs=${RUNS} (best/median, startup included)`);
for (const [name, line] of Object.entries(CORPORA)) {
  const reps = Math.ceil(SIZE / Buffer.byteLength(line));
  const input = line.repeat(reps);
  const file = path.join(tmp, name + '.txt');
  fs.writeFileSync(file, input);
  const inBytes = fs.statSync(file).size;

  const times = [];
  let out = null;
  for (let i = 0; i < RUNS; i++) {
    const t0 = process.hrtime.bigint();
    const res = spawnSync(process.execPath, [MAIN, file],
      { maxBuffer: 256 * 1024 * 1024 });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    if (res.status !== 0) throw new Error(`${name}: exit ${res.status}`);
    out = res.stdout;
  }
  const expected = Buffer.from(reference(input), 'utf8');
  if (!out.equals(expected)) throw new Error(`${name}: output mismatch`);
  times.sort((a, b) => a - b);
  const best = times[0];
  const median = times[Math.floor(times.length / 2)];
  console.log(
    `${name.padEnd(18)} in=${(inBytes / 1048576).toFixed(1).padStart(5)}MiB `
    + `out=${(out.length / 1048576).toFixed(1).padStart(5)}MiB `
    + `best=${best.toFixed(1).padStart(7)}ms median=${median.toFixed(1).padStart(7)}ms `
    + `${(inBytes / 1048576 / (best / 1000)).toFixed(0).padStart(5)} MiB/s  ok`);
}
fs.rmSync(tmp, { recursive: true, force: true });
