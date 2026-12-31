'use strict';
// App-owned credentials. Local overrides keep development keys out of a release.
const fs = require('fs');
const path = require('path');
function read(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } }
function keys() {
  const paths = require('./paths');
  const value = { ...read(path.join(paths.appRoot, 'assets', 'catalog-keys.json')), ...read(path.join(paths.appDir, 'catalog-keys.json')) };
  const result = {
    curseforge: process.env.MCL_CURSEFORGE_KEY || value.curseforge || '',
    giphyDm: process.env.MCL_GIPHY_DM_KEY || value.giphyDm || '',
    giphyLobby: process.env.MCL_GIPHY_LOBBY_KEY || value.giphyLobby || '',
  };
  for (const key of Object.values(result)) require('./log').secret(key);
  return result;
}
module.exports = { keys };
