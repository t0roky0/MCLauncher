'use strict';
// Cosmetic pictures sealed in the installed app (src/main/sealed.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sealed = require('../../src/main/sealed.js');

test('a sealed picture is no picture, and opens back exactly', () => {
  const png = fs.readFileSync(path.join(__dirname, '../../assets/cosmetics/broom/icon.png'));
  const box = sealed.seal(png);
  assert.notEqual(box.readUInt32BE(4), 0x89504e47);
  assert.ok(!box.includes(png.subarray(0, 64)), 'nothing of the PNG shows in it');
  assert.ok(sealed.open(box).equals(png));
  // a fresh IV each time, unless the same bytes are wanted
  assert.ok(!sealed.seal(png).equals(box));
  assert.ok(sealed.seal(png, { same: true }).equals(sealed.seal(png, { same: true })));
});

test('a changed byte is refused, not shown', () => {
  const box = sealed.seal(crypto.randomBytes(500));
  box[box.length - 3] ^= 1;
  assert.throws(() => sealed.open(box));
});

test('reading takes the plain file in the source tree, the sealed one in the installed app', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcl-sealed-'));
  try {
    const pic = crypto.randomBytes(300);
    fs.writeFileSync(path.join(dir, 'texture.png.mcx'), sealed.seal(pic));
    assert.ok(sealed.exists(path.join(dir, 'texture.png')));
    assert.ok(sealed.read(path.join(dir, 'texture.png')).equals(pic));
    assert.ok((await sealed.readAsync(path.join(dir, 'texture.png'))).equals(pic));
    fs.writeFileSync(path.join(dir, 'texture.png'), Buffer.from('plain'));
    assert.equal(sealed.read(path.join(dir, 'texture.png')).toString(), 'plain');
    // only pictures are sealed: other files are never looked for as .mcx
    assert.throws(() => sealed.read(path.join(dir, 'model.json')), /ENOENT/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
