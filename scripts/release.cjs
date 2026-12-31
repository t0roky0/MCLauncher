'use strict';

// Upload to a draft, then publish only after every signed update asset is ready.
// npm run release -- --notes docs/releases/2.1.35.md [--no-build] [--draft]
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const REPO = 't0roky0/MCLauncher';

function credential() {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const result = spawnSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
  const line = result.stdout?.split('\n').find((value) => value.startsWith('password='));
  if (!line) throw new Error('Sign in to GitHub with Git Credential Manager, or set GH_TOKEN.');
  return line.slice(9).trim();
}

function feed(text) {
  const get = (key) => new RegExp(`^${key}: *['\"]?([^'\"\\r\\n]+)`, 'm').exec(text)?.[1]?.trim();
  return { version: get('version'), path: get('path'), sha512: get('sha512') };
}

function uploadAsset(url, file, token) {
  const endpoint = new URL(url);
  if (endpoint.origin !== 'https://uploads.github.com') throw new Error('Unexpected GitHub upload host.');
  // Pass authorization over stdin so it is absent from process arguments and files.
  const config = [
    `url = ${JSON.stringify(endpoint.href)}`,
    `header = ${JSON.stringify(`Authorization: Bearer ${token}`)}`,
    'header = "Accept: application/vnd.github+json"',
    'header = "Content-Type: application/octet-stream"',
  ].join('\n');
  const result = spawnSync(process.platform === 'win32' ? 'curl.exe' : 'curl', [
    '--config', '-', '--fail-with-body', '--silent', '--show-error',
    '--connect-timeout', '20', '--max-time', '600', '--data-binary', `@${file}`,
  ], { input: config, encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024 });
  if (result.error || result.status) throw new Error(`Upload failed for ${path.basename(file)}: ${result.error?.message || result.stderr.trim()}`);
  return JSON.parse(result.stdout);
}

async function main() {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const tag = `v${version}`;
  const notesIndex = process.argv.indexOf('--notes');
  if (notesIndex < 0 || !process.argv[notesIndex + 1]) throw new Error('Provide release notes with --notes <file>.');
  const notes = fs.readFileSync(path.resolve(root, process.argv[notesIndex + 1]), 'utf8');
  const key = crypto.createPrivateKey(
    fs.readFileSync(path.join(os.homedir(), '.mclauncher-release', 'update-signing-key.pem')),
  );
  const trusted = /PUBLIC_KEY = '([^']+)'/.exec(fs.readFileSync(path.join(root, 'src/main/updater.js'), 'utf8'))?.[1];
  if (crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64') !== trusted)
    throw new Error('Release signing key does not match the launcher.');
  const token = credential();
  async function api(endpoint, options = {}) {
    const url = endpoint.startsWith('https://') ? endpoint : `https://api.github.com/repos/${REPO}${endpoint}`;
    const response = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
      signal: AbortSignal.timeout(300000),
    });
    if (!response.ok) throw new Error(`GitHub ${options.method || 'GET'}: HTTP ${response.status}`);
    return response.status === 204 ? null : response.json();
  }
  const releases = await api('/releases?per_page=100');
  let release = releases.find((value) => value.tag_name === tag);
  if (release && !release.draft) throw new Error(`${tag} is already published; increment the version.`);
  if (!process.argv.includes('--no-build')) {
    const result = spawnSync('npm run dist', { cwd: root, shell: true, stdio: 'inherit', windowsHide: true });
    if (result.error || result.status) throw new Error('Installer build failed.');
  }
  const dir = path.join(root, 'release');
  const info = feed(fs.readFileSync(path.join(dir, 'latest.yml'), 'utf8'));
  if (info.version !== version || info.path !== `MCLauncher-Setup-${version}.exe`)
    throw new Error('latest.yml does not match this version.');
  const installer = path.join(dir, info.path);
  const sha512 = crypto.createHash('sha512').update(fs.readFileSync(installer)).digest('base64');
  if (sha512 !== info.sha512) throw new Error('Installer checksum does not match latest.yml.');
  const signature = crypto.sign(null, Buffer.from(`mclauncher-update:1:${version}:${sha512}`), key).toString('base64');
  fs.writeFileSync(`${installer}.sig`, JSON.stringify({ version, sha512, signature }) + '\n');
  const assets = [
    [`${info.path}.blockmap`, `${installer}.blockmap`],
    [`${info.path}.sig`, `${installer}.sig`],
    ['latest.yml', path.join(dir, 'latest.yml')],
    [info.path, installer],
    ['MCLauncher-Setup.exe', installer],
  ];
  for (const [, file] of assets) fs.accessSync(file);
  if (!release)
    release = await api('/releases', {
      method: 'POST',
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: 'main',
        name: `MC Launcher ${version}`,
        body: notes,
        draft: true,
      }),
    });
  else await api(`/releases/${release.id}`, { method: 'PATCH', body: JSON.stringify({ body: notes }) });
  for (const [name, file] of assets) {
    const existing = release.assets.find((asset) => asset.name === name);
    if (existing) await api(`/releases/assets/${existing.id}`, { method: 'DELETE' });
    const data = fs.readFileSync(file);
    console.log(`Uploading ${name} (${(data.length / 1048576).toFixed(1)} MB)`);
    const asset = uploadAsset(`${release.upload_url.split('{')[0]}?name=${encodeURIComponent(name)}`, file, token);
    if (
      asset.size !== data.length ||
      (asset.digest && asset.digest !== `sha256:${crypto.createHash('sha256').update(data).digest('hex')}`)
    )
      throw new Error(`Upload verification failed: ${name}`);
  }
  if (!process.argv.includes('--draft'))
    await api(`/releases/${release.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ draft: false, make_latest: 'true' }),
    });
  console.log(
    `${tag}: ${process.argv.includes('--draft') ? 'draft ready' : 'published'} at https://github.com/${REPO}/releases/tag/${tag}`,
  );
}

if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { feed };
