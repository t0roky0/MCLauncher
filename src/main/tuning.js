'use strict';
// Java's memory and garbage collector picked for each installation, unless
// the player set them by hand: the heap from what the game will carry (how
// many mods, shader packs, a modern version's heavier worlds) within what
// this PC can spare; the collector's flags for the Java it runs on (Aikar's
// G1 set, the one modpack players use; generational ZGC for a big heap on a
// many-core PC with Java 21+). And it learns: a game that ran out of memory
// gets another gigabyte the next time (boosts.json), up to the PC's limit.

const fs = require('fs');
const path = require('path');

const MB = 1;
const GB = 1024 * MB;

// what the game takes, by what it carries
function heapFor({ totalMb, mods = 0, shaders = 0, modern = true, boostMb = 0 }) {
  let want = mods > 0 ? 2.5 * GB + mods * 24 : 2 * GB;
  if (modern) want += 512;            // 1.18+: taller worlds, more chunks in memory
  if (shaders > 0) want += 768;       // Iris/Oculus and their buffers
  want += boostMb;
  // never more than half the PC, and leave the system 3 GB; at most 12 GB (more only makes GC pauses longer)
  const cap = Math.max(2 * GB, Math.min(totalMb / 2, totalMb - 3 * GB, 12 * GB));
  const floor = Math.min(2 * GB, cap);
  const ram = Math.min(cap, Math.max(floor, want));
  return Math.floor(ram / 512) * 512;
}

// Aikar's flags (G1), as Prism/MultiMC offer them: short pauses, young
// generation sized for Minecraft's many short-lived objects
function g1(heapMb) {
  const big = heapMb >= 12 * GB;
  return [
    '-XX:+UseG1GC',
    '-XX:+ParallelRefProcEnabled',
    '-XX:MaxGCPauseMillis=200',
    '-XX:+UnlockExperimentalVMOptions',
    '-XX:+DisableExplicitGC',
    `-XX:G1NewSizePercent=${big ? 40 : 30}`,
    `-XX:G1MaxNewSizePercent=${big ? 50 : 40}`,
    `-XX:G1HeapRegionSize=${big ? 16 : 8}M`,
    `-XX:G1ReservePercent=${big ? 15 : 20}`,
    '-XX:G1HeapWastePercent=5',
    '-XX:G1MixedGCCountTarget=4',
    `-XX:InitiatingHeapOccupancyPercent=${big ? 20 : 15}`,
    '-XX:G1MixedGCLiveThresholdPercent=90',
    '-XX:SurvivorRatio=32',
    '-XX:+PerfDisableSharedMem',
    '-XX:MaxTenuringThreshold=1',
  ];
}

function gcFlags({ javaMajor = 8, heapMb, cores = 4 }) {
  // ZGC: pauses under a millisecond whatever the heap, at the price of CPU —
  // only where there's CPU to spare and a heap big enough to need it.
  // Java 21–22 must be asked for its generational mode; 23+ has only that one
  // (the old switch is obsolete there and later removed: not passed).
  if (javaMajor >= 21 && heapMb >= 8 * GB && cores >= 8) {
    return javaMajor >= 23 ? ['-XX:+UseZGC'] : ['-XX:+UseZGC', '-XX:+ZGenerational'];
  }
  return g1(heapMb);
}

const modern = (mc) => {
  const m = /^1\.(\d+)/.exec(String(mc || ''));
  return m ? Number(m[1]) >= 18 : true;   // 26.x and snapshots count as modern
};

// how many mods and shader packs an installation's folder has (enabled ones)
function countIn(dir, re) {
  try {
    return fs.readdirSync(dir).filter((n) => re.test(n)).length;
  } catch {
    return 0;
  }
}

function tune({ totalMb, cores, gameDir, loader, mcVersion, javaMajor, boostMb = 0 }) {
  const mods = loader && loader !== 'vanilla' ? countIn(path.join(gameDir, 'mods'), /\.jar$/i) : 0;
  const shaders = countIn(path.join(gameDir, 'shaderpacks'), /\.zip$|^[^.]+$/i);
  const ramMb = heapFor({ totalMb, mods, shaders, modern: modern(mcVersion), boostMb });
  const gc = gcFlags({ javaMajor, heapMb: ramMb, cores });
  return { ramMb, gc, mods, shaders, boostMb, collector: gc.includes('-XX:+UseZGC') ? 'ZGC' : 'G1' };
}

// ---- learning from running out of memory ----------------------------------------------------------
const OOM = /java\.lang\.OutOfMemoryError|Could not reserve enough space for object heap|GC overhead limit exceeded/i;

function boostsFile() {
  return path.join(require('./paths').appDir, 'boosts.json');
}
function readBoosts() {
  try {
    const o = JSON.parse(fs.readFileSync(boostsFile(), 'utf8'));
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}
function boostFor(installId) {
  const v = Number(readBoosts()[installId]);
  return Number.isFinite(v) && v > 0 ? Math.min(8 * GB, v) : 0;
}
// a game that ended out of memory: a gigabyte more next time
function learn(installId, text) {
  if (!installId || !OOM.test(String(text || ''))) return 0;
  const all = readBoosts();
  const next = Math.min(8 * GB, (Number(all[installId]) || 0) + GB);
  all[installId] = next;
  try {
    fs.writeFileSync(boostsFile(), JSON.stringify(all));
  } catch { /* next time, then */ }
  return next;
}

module.exports = { tune, heapFor, gcFlags, boostFor, learn, OOM };
