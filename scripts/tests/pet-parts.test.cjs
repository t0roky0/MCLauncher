const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { bake } = require('../../src/main/cosmetic-mesh.js');

const assets = path.join(__dirname, '../../assets/cosmetics');
const read = (file) => JSON.parse(fs.readFileSync(path.join(assets, file), 'utf8'));

test('the sheep: its ears and eyes sit in its head and turn with it, in every engine', () => {
  const model = read('sheep/model.json');
  const parent = Object.fromEntries(model.bones.map((b) => [b.name, b.parent || null]));
  for (const p of ['ear_l', 'ear_r', 'eye_l', 'eye_r']) assert.equal(parent[p], 'head', p);
  assert.equal(parent.head, null);
  assert.ok(model.bones.find((b) => b.name === 'head').anim.rot, 'the head looks about');
  // the Java agent: a part line ends with the index of the part it sits in
  const index = model.bones.map((b) => b.name);
  const lines = bake(model).split('\n').filter((l) => l.startsWith('part '));
  assert.equal(lines.length, model.bones.length);
  lines.forEach((l, i) => {
    const up = Number(l.split(' ').at(-1));
    assert.equal(up, parent[index[i]] ? index.indexOf(parent[index[i]]) : -1, index[i]);
  });
  // Bedrock: the bones nested the same way
  const geo = read('sheep/sheep.geo.json')['minecraft:geometry'][0].bones;
  for (const p of ['ear_l', 'ear_r', 'eye_l', 'eye_r']) assert.equal(geo.find((b) => b.name === p).parent, 'head', p);
});

test('the sheep and the chick blink: their eyes are parts of their own, squashed now and then', () => {
  for (const id of ['sheep', 'chick']) {
    const model = read(`${id}/model.json`);
    for (const eye of ['eye_l', 'eye_r']) {
      const b = model.bones.find((x) => x.name === eye);
      assert.ok(b && b.anim && b.anim.blink && b.anim.blink.squash > 0.5, `${id} ${eye}`);
      assert.ok(model.cubes.some((c) => c.bone === eye), `${id} ${eye} has its plate`);
    }
    const anim = read(`${id}/${id}.animation.json`).animations[`animation.mcl.${id}.idle`].bones;
    assert.ok(anim.eye_l.scale && anim.eye_r.scale, `${id}: Bedrock blinks too`);
  }
});

test('a model with no nested parts bakes as before: no parent, -1', () => {
  const model = read('capybara/model.json');
  for (const l of bake(model).split('\n').filter((x) => x.startsWith('part '))) assert.equal(l.split(' ').at(-1), '-1');
});
