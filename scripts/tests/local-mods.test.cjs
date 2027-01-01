const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { importFiles } = require('../../src/main/local-mods');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mcl-local-mods-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'mods');
  fs.mkdirSync(dir);
  const jar = (name, body = 'mod') => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(body)]));
    return file;
  };
  return { root, dir, jar };
}

test('drop imports multiple files, preserves sources and never overwrites enabled or disabled mods', async t => {
  const { dir, jar } = fixture(t);
  const first = jar('first.jar'), second = jar('second.jar.disabled');
  const result = await importFiles(dir, [first, second, first]);
  assert.deepEqual(result.added, ['first.jar', 'second.jar.disabled']);
  assert.deepEqual(result.skipped, ['first.jar']);
  for (const file of [first, second]) assert.deepEqual(fs.readFileSync(path.join(dir, path.basename(file))), fs.readFileSync(file));
  const old = fs.readFileSync(path.join(dir, 'first.jar'));
  const again = await importFiles(dir, [jar('another/first.jar', 'replacement'), jar('second.jar'), path.join(dir, 'first.jar')]);
  assert.equal(again.added.length, 0);
  assert.equal(again.skipped.length, 3);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'first.jar')), old);
  assert.equal(fs.existsSync(path.join(dir, 'second.jar')), false);
});

test('mixed drops reject folders, missing files, relative paths and renamed non-JARs while importing valid files', async t => {
  const { root, dir, jar } = fixture(t);
  const folder = path.join(root, 'folder.jar');
  fs.mkdirSync(folder);
  const fake = path.join(root, 'fake.jar');
  fs.writeFileSync(fake, 'not a zip');
  const result = await importFiles(dir, [folder, fake, path.join(root, 'missing.jar'), '../escape.jar', jar('photo.png'), null, jar('good.JAR')]);
  assert.deepEqual(result.added, ['good.JAR']);
  assert.equal(result.rejected.length, 6);
  assert.deepEqual(fs.readdirSync(dir), ['good.JAR']);
});

test('invalid batches fail before copying any file', async t => {
  const { dir, jar } = fixture(t);
  for (const files of [null, [], Array(257).fill(jar('mod.jar'))]) await assert.rejects(importFiles(dir, files), /1 and 256/);
  assert.deepEqual(fs.readdirSync(dir), []);
});
