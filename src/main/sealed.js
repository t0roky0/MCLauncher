'use strict';
// The cosmetics' pictures (icon.png, texture.png, bedrock.tga) go into the
// installed launcher sealed: <file>.mcx, AES-128-GCM, opened only in memory
// when the window shows them, the Java agent wears them or the Bedrock pack is
// written (Bedrock reads its pack from disk: that copy can't be hidden). Taken
// out of app.asar, a sealed file is noise, not a picture. The source tree
// keeps the plain files, and they're used as they are
// (scripts/seal-assets.cjs seals them for the build).
//
// Not a vault — the key is in the program — but nothing a copy of the
// install folder hands over; owning a shop item is still the server's
// receipt (cosmetic-trust.js), not the picture.

const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;

const MAGIC = Buffer.from('MCX1');
const SEALED = /\.(png|tga)$/i;
// the key, from pieces (not one string to search the program for). 128 bits:
// the Java agent opens these on Mojang's old Java 8 (8u51), whose crypto policy
// refuses AES-256
const KEY = crypto.createHash('sha256')
  .update(Buffer.from([0x6d, 0x63, 0x6c, 0x2d, 0x63, 0x6f, 0x73, 0x6d]))
  .update('etics:sealed:1')
  .update(Buffer.from('a7f3c19e5b0d42e8', 'hex'))
  .digest()
  .subarray(0, 16);

// same: the same picture seals to the same bytes (copies in a folder named by
// their content: the agent's); otherwise a fresh IV every time
function seal(plain, { same = false } = {}) {
  const iv = same ? crypto.createHash('sha256').update(plain).digest().subarray(0, 12) : crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-128-gcm', KEY, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}

function open(sealed) {
  if (sealed.length < 32 || !sealed.subarray(0, 4).equals(MAGIC)) throw new Error('not a sealed file');
  const d = crypto.createDecipheriv('aes-128-gcm', KEY, sealed.subarray(4, 16));
  d.setAuthTag(sealed.subarray(16, 32));
  return Buffer.concat([d.update(sealed.subarray(32)), d.final()]);
}

// a file's bytes: the plain one if it's there (the source tree), else its sealed copy opened
function read(file) {
  try {
    return fs.readFileSync(file);
  } catch (e) {
    if (e.code !== 'ENOENT' || !SEALED.test(file)) throw e;
  }
  return open(fs.readFileSync(`${file}.mcx`));
}

async function readAsync(file) {
  try {
    return await fsp.readFile(file);
  } catch (e) {
    if (e.code !== 'ENOENT' || !SEALED.test(file)) throw e;
  }
  return open(await fsp.readFile(`${file}.mcx`));
}

const exists = (file) => fs.existsSync(file) || (SEALED.test(file) && fs.existsSync(`${file}.mcx`));

module.exports = { seal, open, read, readAsync, exists, SEALED };
