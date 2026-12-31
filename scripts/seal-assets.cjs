'use strict';
// For the build: the cosmetics' pictures sealed (src/main/sealed.js) into
// build-sealed/cosmetics/<id>/<file>.mcx; electron-builder packs those in
// place of the plain PNG/TGA files (package.json: build.files).
const fs = require('fs');
const path = require('path');
const sealed = require('../src/main/sealed.js');

const root = path.resolve(__dirname, '..');
const from = path.join(root, 'assets', 'cosmetics');
const to = path.join(root, 'build-sealed', 'cosmetics');
fs.rmSync(path.join(root, 'build-sealed'), { recursive: true, force: true });
let n = 0;
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (sealed.SEALED.test(e.name)) {
      const out = path.join(to, path.relative(from, p)) + '.mcx';
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const bytes = sealed.seal(fs.readFileSync(p));
      // checked: what's packed opens back to the very picture
      if (!sealed.open(bytes).equals(fs.readFileSync(p))) throw new Error(`sealing ${p} failed`);
      fs.writeFileSync(out, bytes);
      n++;
    }
  }
})(from);
console.log(`[seal-assets] ${n} cosmetic pictures sealed into build-sealed/cosmetics`);
