'use strict';
// The Mods tab's choices (src/main/modrinth.js): which version goes in, what a
// pack may write where, where files may come from.
const test = require('node:test');
const assert = require('node:assert');
const m = require('../../src/main/modrinth.js');

const v = (id, type, loaders, games, date, deps = []) => ({ id, project_id: 'p', version_type: type, loaders, game_versions: games, date_published: date, dependencies: deps, files: [{ primary: true, filename: `${id}.jar`, url: `https://cdn.modrinth.com/${id}.jar`, hashes: { sha1: 'a'.repeat(40) } }] });

test('the version that fits: its Minecraft and loader, a release before a beta, the newest', () => {
  const list = [
    v('beta-new', 'beta', ['fabric'], ['1.21.11'], '2026-10-20'),
    v('rel-old', 'release', ['fabric'], ['1.21.11'], '2026-09-01'),
    v('rel-new', 'release', ['fabric'], ['1.21.11'], '2026-10-01'),
    v('other-mc', 'release', ['fabric'], ['26.3'], '2026-10-22'),
    v('forge', 'release', ['forge'], ['1.21.11'], '2026-10-22'),
  ];
  assert.strictEqual(m.pickVersion(list, { mcVersion: '1.21.11', loader: 'fabric' }).id, 'rel-new');
  assert.strictEqual(m.pickVersion(list, { mcVersion: '1.21.11', loader: 'forge' }).id, 'forge');
  assert.strictEqual(m.pickVersion(list, { mcVersion: '1.20.1', loader: 'fabric' }), null);
  // Quilt takes Fabric builds, its own first
  const q = [v('fab', 'release', ['fabric'], ['1.21.11'], '2026-10-10'), v('qui', 'release', ['quilt'], ['1.21.11'], '2026-10-01')];
  assert.strictEqual(m.pickVersion(q, { mcVersion: '1.21.11', loader: 'quilt' }).id, 'qui');
  assert.strictEqual(m.pickVersion([q[0]], { mcVersion: '1.21.11', loader: 'quilt' }).id, 'fab');
  assert.strictEqual(m.pickVersion(q, { mcVersion: '1.21.11', loader: 'vanilla' }), null);
});

test('required mods come along; optional and incompatible ones do not', () => {
  const x = v('x', 'release', ['fabric'], ['1.21.11'], '2026-10-01', [
    { project_id: 'fabric-api', dependency_type: 'required' },
    { version_id: 'pinned', dependency_type: 'required' },
    { project_id: 'modmenu', dependency_type: 'optional' },
    { project_id: 'optifine', dependency_type: 'incompatible' },
  ]);
  assert.deepStrictEqual(m.requiredDeps(x), [{ projectId: 'fabric-api', versionId: '' }, { projectId: '', versionId: 'pinned' }]);
  assert.deepStrictEqual(m.incompatibleWith(x), ['optifine']);
});

test('a pack writes only inside its installation', () => {
  assert.strictEqual(m.safeRelPath('mods/sodium.jar'), 'mods/sodium.jar');
  assert.strictEqual(m.safeRelPath('config\\iris.properties'), 'config/iris.properties');
  for (const bad of ['../evil.jar', 'mods/../../x', '/etc/passwd', 'C:\\Windows\\x.dll', 'mods/a:b', 'mods/x. ', '', 'a/\0b']) assert.strictEqual(m.safeRelPath(bad), null, bad);
  assert.deepStrictEqual(m.overrideTarget('overrides/config/a.json'), { rel: 'config/a.json', client: false });
  assert.deepStrictEqual(m.overrideTarget('client-overrides/options.txt'), { rel: 'options.txt', client: true });
  assert.strictEqual(m.overrideTarget('server-overrides/x'), null);
  assert.strictEqual(m.overrideTarget('overrides/../../x'), null);
  assert.strictEqual(m.safeFileName('sodium-0.9.jar'), 'sodium-0.9.jar');
  assert.strictEqual(m.safeFileName('evil.exe'), null);
});

test('files come only from the hosts a pack may name, over https', () => {
  assert.ok(m.allowedDownload('https://cdn.modrinth.com/data/x.jar'));
  assert.ok(m.allowedDownload('https://github.com/a/b/releases/x.jar'));
  assert.ok(!m.allowedDownload('http://cdn.modrinth.com/x.jar'));
  assert.ok(!m.allowedDownload('https://evil.example/x.jar'));
  assert.ok(!m.allowedDownload('https://cdn.modrinth.com.evil.example/x.jar'));
});

test('modrinth.index.json: what to make, client files only, every file hashed and from a known host', () => {
  const good = {
    formatVersion: 1, game: 'minecraft', name: 'Pack', versionId: '1.0',
    dependencies: { minecraft: '26.2', 'fabric-loader': '0.19.5' },
    files: [
      { path: 'mods/a.jar', hashes: { sha1: 'b'.repeat(40), sha512: 'c'.repeat(128) }, downloads: ['https://cdn.modrinth.com/a.jar'], fileSize: 10 },
      { path: 'mods/server.jar', env: { client: 'unsupported', server: 'required' }, hashes: { sha1: 'd'.repeat(40) }, downloads: ['https://cdn.modrinth.com/s.jar'] },
      { path: 'mods/opt.jar', env: { client: 'optional' }, hashes: { sha1: 'e'.repeat(40) }, downloads: ['https://cdn.modrinth.com/o.jar'] },
    ],
  };
  const p = m.parseMrpackIndex(good);
  assert.strictEqual(p.mcVersion, '26.2');
  assert.strictEqual(p.loader, 'fabric');
  assert.strictEqual(p.loaderVersion, '0.19.5');
  assert.deepStrictEqual(p.files.map((f) => [f.path, f.optional]), [['mods/a.jar', false], ['mods/opt.jar', true]]);
  assert.throws(() => m.parseMrpackIndex({ ...good, files: [{ path: '../x.jar', hashes: { sha1: 'b'.repeat(40) }, downloads: ['https://cdn.modrinth.com/a.jar'] }] }), /путь/);
  assert.throws(() => m.parseMrpackIndex({ ...good, files: [{ path: 'mods/x.jar', hashes: {}, downloads: ['https://cdn.modrinth.com/a.jar'] }] }), /SHA-1/);
  assert.throws(() => m.parseMrpackIndex({ ...good, files: [{ path: 'mods/x.jar', hashes: { sha1: 'b'.repeat(40) }, downloads: ['https://evil.example/a.jar'] }] }), /ссылки/);
  assert.throws(() => m.parseMrpackIndex({ ...good, formatVersion: 2 }));
  assert.throws(() => m.parseMrpackIndex(null));
});

test('a shader pack: one for Iris made for this game, else the newest for Iris', () => {
  const z = (id, type, loaders, games, date) => ({ ...v(id, type, loaders, games, date), files: [{ primary: true, filename: `${id}.zip`, url: `https://cdn.modrinth.com/${id}.zip`, hashes: { sha1: 'a'.repeat(40) } }] });
  const list = [z('new-any', 'release', ['iris'], ['26.3'], '2026-10-20'), z('fits', 'release', ['iris', 'optifine'], ['1.21.11'], '2026-09-01'), z('canvas', 'release', ['canvas'], ['1.21.11'], '2026-10-22')];
  assert.strictEqual(m.pickShaderVersion(list, '1.21.11').id, 'fits');
  assert.strictEqual(m.pickShaderVersion(list, '1.20.1').id, 'new-any');
  assert.strictEqual(m.pickShaderVersion([v('jar', 'release', ['iris'], ['1.21.11'], '2026-10-01')], '1.21.11'), null);
  assert.strictEqual(m.safeShaderName('BSL_v8.4.zip'), 'BSL_v8.4.zip');
  assert.strictEqual(m.safeShaderName('../x.zip'), 'x.zip');
  assert.strictEqual(m.safeShaderName('x.jar'), null);
});

test('a resource pack: one made for this game, else the newest release; searched as a resource pack', () => {
  const z = (id, type, loaders, games, date) => ({ ...v(id, type, loaders, games, date), files: [{ primary: true, filename: `${id}.zip`, url: `https://cdn.modrinth.com/${id}.zip`, hashes: { sha1: 'a'.repeat(40) } }] });
  const list = [z('newest', 'release', ['minecraft'], ['26.3'], '2026-10-20'), z('fits', 'release', ['minecraft'], ['1.21.11'], '2026-08-01'), z('beta', 'beta', ['minecraft'], ['1.21.11'], '2026-10-01')];
  assert.strictEqual(m.pickResourcePackVersion(list, '1.21.11').id, 'fits');
  assert.strictEqual(m.pickResourcePackVersion(list, '1.8.9').id, 'newest');
  assert.strictEqual(m.pickResourcePackVersion([v('jar', 'release', ['minecraft'], ['1.21.11'], '2026-10-01')], '1.21.11'), null);
  assert.strictEqual(JSON.parse(m.searchFacets({ type: 'resourcepack', gameVersion: '1.21.11', categories: ['combat'] }))[0][0], 'project_type:resourcepack');
});

test('a pack of one’s own: what Modrinth has by its link, the loader named the way packs name it', () => {
  const idx = m.buildMrpackIndex({
    name: 'Моя сборка', mcVersion: '1.21.11', loader: 'fabric', loaderVersion: '0.19.3 (stable)',
    files: [
      { path: 'mods/iris.jar', sha1: 'b'.repeat(40), sha512: 'c'.repeat(128), size: 5, url: 'https://cdn.modrinth.com/iris.jar' },
      { path: 'shaderpacks/bsl.zip', sha1: 'd'.repeat(40), sha512: 'e'.repeat(128), size: 7, url: 'https://cdn.modrinth.com/bsl.zip' },
      { path: '../evil.jar', sha1: 'f'.repeat(40), sha512: 'f'.repeat(128), size: 1, url: 'https://cdn.modrinth.com/e.jar' },
      { path: 'mods/x.jar', sha1: 'f'.repeat(40), sha512: 'f'.repeat(128), size: 1, url: 'https://evil.example/x.jar' },
    ],
  });
  assert.deepStrictEqual(idx.dependencies, { minecraft: '1.21.11', 'fabric-loader': '0.19.3' });
  assert.deepStrictEqual(idx.files.map((f) => [f.path, f.env.server]), [['mods/iris.jar', 'required'], ['shaderpacks/bsl.zip', 'unsupported']]);
  // what it writes, it reads back
  const back = m.parseMrpackIndex(idx);
  assert.strictEqual(back.loader, 'fabric');
  assert.strictEqual(back.files.length, 2);
  assert.strictEqual(m.buildMrpackIndex({ name: 'N', mcVersion: '26.3', loader: 'neoforge', loaderVersion: '26.3.0.95', files: [] }).dependencies.neoforge, '26.3.0.95');
});

test('the search asks for this installation’s loader and version', () => {
  const facets = JSON.parse(m.searchFacets({ type: 'mod', loader: 'fabric', gameVersion: '1.21.11', categories: ['optimization'] }));
  assert.deepStrictEqual(facets, [['project_type:mod'], ['categories:fabric'], ['versions:1.21.11'], ['categories:optimization']]);
  const url = new URL(m.searchUrl({ query: 'sodium', index: 'nope', limit: 500 }));
  assert.strictEqual(url.searchParams.get('index'), 'relevance');
  assert.strictEqual(url.searchParams.get('limit'), '50');
  assert.strictEqual(JSON.parse(m.searchFacets({ type: 'modpack' }))[0][0], 'project_type:modpack');
});

test("a modpack's version for the loader and Minecraft picked: a release first, the newest; open filters take any", () => {
  const list = [
    v('fab-120', 'release', ['fabric'], ['1.20.1'], '2026-01-01'),
    v('fab-121-beta', 'beta', ['fabric'], ['1.21.1'], '2026-09-01'),
    v('fab-121', 'release', ['fabric'], ['1.21.1'], '2026-05-01'),
    v('neo-121', 'release', ['neoforge'], ['1.21.1'], '2026-06-01'),
  ];
  assert.strictEqual(m.pickPackVersion(list, { loader: 'fabric', gameVersion: '1.21.1' }).id, 'fab-121');
  assert.strictEqual(m.pickPackVersion(list, { loader: 'neoforge' }).id, 'neo-121');
  assert.strictEqual(m.pickPackVersion(list, { gameVersion: '1.20.1' }).id, 'fab-120');
  assert.strictEqual(m.pickPackVersion(list, {}).id, 'neo-121');
  assert.strictEqual(m.pickPackVersion(list, { loader: 'forge' }), null);
  // Quilt's pack is Quilt's: a Fabric one isn't taken for it
  assert.strictEqual(m.pickPackVersion(list, { loader: 'quilt' }), null);
});

test("a search hit's loaders and Minecraft range for its card", () => {
  const hit = m.slimHit({ project_id: 'x', categories: ['fabric', 'optimization', 'quilt'], versions: ['1.19.2', '1.20.1', '23w31a', '1.21.1'] });
  assert.deepStrictEqual(hit.loaders, ['fabric', 'quilt']);
  assert.strictEqual(hit.mcFrom, '1.19.2');
  assert.strictEqual(hit.mcTo, '1.21.1');
});
