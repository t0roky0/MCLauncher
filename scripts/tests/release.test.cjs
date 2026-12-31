const { test } = require('node:test');
const assert = require('node:assert/strict');
const { feed } = require('../release.cjs');

test('release feed reads top-level fields without confusing nested file entries', () => {
  assert.deepEqual(
    feed(
      'version: 2.1.35\r\nfiles:\r\n  - url: other.exe\r\n    sha512: nested\r\npath: MCLauncher-Setup-2.1.35.exe\r\nsha512: abc+/==\r\n',
    ),
    {
      version: '2.1.35',
      path: 'MCLauncher-Setup-2.1.35.exe',
      sha512: 'abc+/==',
    },
  );
});
