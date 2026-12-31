'use strict';
// The overlay's game settings (config.game) for both games:
// - Java: "#comfort" lines in the agent's data file (game-skins.js writes it;
//   the agent reads it every quarter second — agent Comfort.java);
// - Bedrock: comfort.ini next to the module's bridge (bedrock-native
//   comfort.cpp reads it every half second).
// Fullbright and zoom are removed: both are always written as off, so a game
// (or a file left by an older launcher) doesn't keep them on.

const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const config = require('./config');
const log = require('./log');

// Java's lines (the agent's data file)
function agentLines() {
  const g = (config.get() || {}).game || {};
  const bool = (v) => (v ? '1' : '0');
  return [
    '#comfort\tfullbright\t0',
    '#comfort\tzoom\t0',
    `#comfort\tvsync\t${g.vsync || 'game'}`,
    `#comfort\tautoSprint\t${bool(g.autoSprint)}`,
    `#comfort\tnoFire\t${bool(g.noFire)}`,
  ];
}

const iniFile = () => path.join(paths.appDir, 'bedrock-bridge', 'comfort.ini');

// Bedrock's comfort.ini: all of it, whole (a temporary file put in its place);
// the module's own F8 panel writes the same keys, so what's there is kept.
let lastIni = '';
function writeBedrock() {
  const g = (config.get() || {}).game || {};
  const values = {
    autoSprint: g.autoSprint ? 1 : 0,
    fullbright: 0,
    zoom: 0,
    vsync: { game: 0, on: 1, off: 2 }[g.vsync] || 0,
  };
  const text = `﻿[comfort]\r\n${Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\r\n')}\r\n`;
  if (text === lastIni && fs.existsSync(iniFile())) return;
  try {
    fs.mkdirSync(path.dirname(iniFile()), { recursive: true });
    fs.writeFileSync(`${iniFile()}.tmp`, text, 'utf16le');
    fs.renameSync(`${iniFile()}.tmp`, iniFile());
    lastIni = text;
  } catch (e) {
    // the module is reading it this very moment: again on the next change (or in a second)
    if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) setTimeout(writeBedrock, 1000);
    else log.warn(`Game settings (Bedrock): ${e.message}`);
  }
}

// Both games: after any change of config.game
let lastGame = '';
let lastFire = null;
function apply(force = false) {
  const now = JSON.stringify((config.get() || {}).game || {});
  if (!force && now === lastGame) return;
  lastGame = now;
  writeBedrock();
  // Bedrock's low fire is a file the game gets from us (bedrock-cosmetics.js): in line on the next world
  const fire = !!((config.get() || {}).game || {}).noFire;
  if (lastFire !== null && fire !== lastFire) require('./bedrock-cosmetics').sync().catch((e) => log.warn(`Bedrock low fire: ${e.message}`));
  lastFire = fire;
  try { require('./game-skins').refresh(); } catch (e) { log.warn(`Game settings (Java): ${e.message}`); }
}

module.exports = { agentLines, writeBedrock, apply };
