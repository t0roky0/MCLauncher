'use strict';
// .mrpack files: the launcher's icon in Explorer and opening by double click.
// Written into the current user's registry, so no administrator is needed.

const fs = require('fs');
const { execFile } = require('child_process');

const PROG_ID = 'MCLauncher.mrpack';
const CLASSES = 'HKCU\\Software\\Classes';

// The pack Windows handed us on the command line, or ''.
function packFromArgv(argv) {
  const hit = (argv || []).find((a) => /\.mrpack$/i.test(String(a)) && !String(a).startsWith('--') && fs.existsSync(a));
  return hit ? String(hit) : '';
}

// exe: what to start; appDir: only when run from the project (electron.exe needs it)
function entries({ exe, appDir, icon }) {
  const command = [exe, appDir].filter(Boolean).map((p) => `"${p}"`).join(' ') + ' "%1"';
  return [
    [`${CLASSES}\\.mrpack`, '', PROG_ID],
    [`${CLASSES}\\.mrpack\\OpenWithProgids`, PROG_ID, ''],
    [`${CLASSES}\\${PROG_ID}`, '', 'Сборка MC Launcher'],
    [`${CLASSES}\\${PROG_ID}\\DefaultIcon`, '', `"${icon}",0`],
    [`${CLASSES}\\${PROG_ID}\\shell\\open\\command`, '', command],
  ];
}

const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true }, (e) => (e ? reject(e) : resolve()));
});

async function register({ app, paths, log }) {
  if (process.platform !== 'win32') return;
  try {
    const packaged = app.isPackaged;
    for (const [key, name, value] of entries({
      exe: process.execPath,
      appDir: packaged ? '' : paths.appRoot,
      icon: packaged ? process.execPath : paths.asset('icon', 'app.ico'),
    })) {
      await run('reg', ['add', key, ...(name ? ['/v', name] : ['/ve']), '/d', value, '/f']);
    }
    // ask Explorer to redraw icons; fine if this Windows has no such tool
    await run('ie4uinit.exe', ['-show']).catch(() => {});
  } catch (e) {
    log.warn(`.mrpack association: ${e.message}`);
  }
}

module.exports = { register, packFromArgv, entries };
