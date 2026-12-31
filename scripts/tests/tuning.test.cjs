'use strict';
// Java's memory and collector picked per installation (src/main/tuning.js).
const test = require('node:test');
const assert = require('node:assert');
const m = require('../../src/main/tuning.js');

test('the heap grows with what the game carries, within what the PC can spare', () => {
  const pc16 = 16384;
  assert.strictEqual(m.heapFor({ totalMb: pc16, mods: 0, modern: false }), 2048);
  assert.strictEqual(m.heapFor({ totalMb: pc16, mods: 0, modern: true }), 2560);
  assert.ok(m.heapFor({ totalMb: pc16, mods: 150, modern: true }) > m.heapFor({ totalMb: pc16, mods: 30, modern: true }));
  assert.ok(m.heapFor({ totalMb: pc16, mods: 30, shaders: 1 }) > m.heapFor({ totalMb: pc16, mods: 30 }));
  // never over half the PC, nor over 12 GB
  assert.strictEqual(m.heapFor({ totalMb: pc16, mods: 400 }), 8192);
  assert.strictEqual(m.heapFor({ totalMb: 65536, mods: 900 }), 12288);
  // a small PC still gets 2 GB
  assert.strictEqual(m.heapFor({ totalMb: 4096, mods: 100 }), 2048);
  // in 512 MB steps
  assert.strictEqual(m.heapFor({ totalMb: pc16, mods: 37 }) % 512, 0);
  // after running out of memory: a gigabyte more
  assert.strictEqual(m.heapFor({ totalMb: pc16, mods: 30, boostMb: 1024 }) - m.heapFor({ totalMb: pc16, mods: 30 }), 1024);
});

test('the collector: G1 (Aikar) by default, generational ZGC only for big heaps on many cores with Java 21+', () => {
  const g = m.gcFlags({ javaMajor: 17, heapMb: 6144, cores: 16 });
  assert.ok(g.includes('-XX:+UseG1GC'));
  // experimental flags only after they're unlocked
  assert.ok(g.indexOf('-XX:+UnlockExperimentalVMOptions') < g.indexOf('-XX:G1NewSizePercent=30'));
  assert.deepStrictEqual(m.gcFlags({ javaMajor: 21, heapMb: 8192, cores: 12 }), ['-XX:+UseZGC', '-XX:+ZGenerational']);
  // 23+: generational is the only ZGC, its old switch not passed
  assert.deepStrictEqual(m.gcFlags({ javaMajor: 25, heapMb: 10240, cores: 12 }), ['-XX:+UseZGC']);
  assert.ok(m.gcFlags({ javaMajor: 21, heapMb: 8192, cores: 4 }).includes('-XX:+UseG1GC'));
  assert.ok(m.gcFlags({ javaMajor: 8, heapMb: 4096, cores: 16 }).includes('-XX:+UseG1GC'));
});

test('running out of memory is recognised in the game output or its crash report', () => {
  assert.ok(m.OOM.test('Exception in thread "Render thread" java.lang.OutOfMemoryError: Java heap space'));
  assert.ok(m.OOM.test('Could not reserve enough space for object heap'));
  assert.ok(!m.OOM.test('java.lang.NullPointerException'));
});
