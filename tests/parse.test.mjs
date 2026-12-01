// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const context = vm.createContext({Intl, console});
for (const file of ['csv.js', 'parse.js', 'samples.js']) vm.runInContext(readFileSync(new URL(file, root), 'utf8'), context);
vm.runInContext('this.api = {parseExport, timecode, retentionAt, retentionSamples};', context);
const {parseExport, timecode, retentionAt, retentionSamples} = context.api;

test('every bundled sample parses', () => {
  for (const sample of retentionSamples) assert.doesNotThrow(() => parseExport(sample.text, sample.name), sample.name);
});

test('a retention CSV becomes a sorted curve with seconds from timestamps', () => {
  const {curve} = parseExport('Timestamp,Audience retention (%)\n0:10,71\n0:00,100\n0:05,83\n', 'Intro test.csv');
  assert.equal(curve.name, 'Intro test');
  assert.deepEqual([...curve.points.map(p => p.seconds)], [0, 5, 10]);
  assert.deepEqual([...curve.points.map(p => p.percent)], [100, 83, 71]);
});

test('audience watch ratio is converted to a percentage', () => {
  const {curve} = parseExport('Elapsed seconds,Audience watch ratio\n0,1\n30,0.5\n', 'ratio.csv');
  assert.deepEqual([...curve.points.map(p => p.percent)], [100, 50]);
});

test('bad rows and empty files give clear errors', () => {
  assert.throws(() => parseExport('', 'empty.csv'), /Empty CSV/);
  assert.throws(() => parseExport('Timestamp,Audience retention (%)\n', 'head.csv'), /Header only/);
  assert.throws(() => parseExport('Timestamp,Audience retention (%)\nsoon,50\n', 'bad.csv'), /valid timestamp/);
});

test('timecodes format minutes and hours', () => {
  assert.equal(timecode(0), '00:00');
  assert.equal(timecode(75), '01:15');
  assert.equal(timecode(3725), '1:02:05');
});

test('retention is interpolated between points and empty past the end', () => {
  const curve = {points: [{seconds: 0, percent: 100}, {seconds: 10, percent: 50}]};
  assert.equal(retentionAt(curve, 5), 75);
  assert.equal(retentionAt(curve, 10), 50);
  assert.equal(retentionAt(curve, 11), null);
});
