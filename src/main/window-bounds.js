'use strict';
// All bounds are Electron device-independent pixels, including Windows scaling.
function fitBounds(state, area, defW=1140, defH=800) {
  const s=state||{};
  const width=Math.min(area.width,Math.max(Math.min(900,area.width),Number(s.width)||defW));
  const height=Math.min(area.height,Math.max(Math.min(580,area.height),Number(s.height)||defH));
  const wantedX=Number.isFinite(s.x)?s.x:area.x+Math.round((area.width-width)/2);
  const wantedY=Number.isFinite(s.y)?s.y:area.y+Math.round((area.height-height)/2);
  return {width,height,x:Math.max(area.x,Math.min(wantedX,area.x+area.width-width)),y:Math.max(area.y,Math.min(wantedY,area.y+area.height-height))};
}
// The main window: one size, everything laid out for it (since 2.1.26 a little
// bigger — with Mods in the nav, 1261×860 cut the account's name off); not
// stretched by its edges, but maximized from the title bar (index.js).
const MAIN_WINDOW_SIZE = Object.freeze({ width: 1366, height: 880 });
function mainBounds(state, area) {
  const s = state || {};
  const width = Math.min(area.width, MAIN_WINDOW_SIZE.width);
  const height = Math.min(area.height, MAIN_WINDOW_SIZE.height);
  // where it was, if that was this size (else the middle of the screen)
  const same = Number(s.width) === width && Number(s.height) === height;
  const wantedX = same && Number.isFinite(s.x) ? s.x : area.x + Math.round((area.width - width) / 2);
  const wantedY = same && Number.isFinite(s.y) ? s.y : area.y + Math.round((area.height - height) / 2);
  return {
    width, height,
    x: Math.max(area.x, Math.min(wantedX, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(wantedY, area.y + area.height - height)),
  };
}
module.exports={fitBounds, mainBounds, MAIN_WINDOW_SIZE};
