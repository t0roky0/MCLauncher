'use strict';
const MAX_BYTES = 500 * 1024;
function mediaUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && /^(media\d*|i)\.giphy\.com$/.test(u.hostname) && /\.gif$/i.test(u.pathname) ? u.href : '';
  } catch { return ''; }
}
function slimGif(item) {
  if (!item || !/^[a-zA-Z0-9]{1,80}$/.test(item.id || '')) return null;
  const images = item.images || {};
  const chosen = ['fixed_width', 'fixed_height', 'fixed_width_small', 'fixed_height_small'].map(k => images[k]).find(x => x && mediaUrl(x.url) && Number(x.size) > 0 && Number(x.size) <= MAX_BYTES);
  if (!chosen) return null;
  return { id: item.id, title: String(item.title || 'GIF').slice(0, 120), url: mediaUrl(chosen.url), preview: mediaUrl(images.fixed_width_small?.url) || mediaUrl(chosen.url), width: Math.min(640, Number(chosen.width) || 200), height: Math.min(640, Number(chosen.height) || 150) };
}
function gifData(bytes) {
  if (bytes.length > MAX_BYTES || bytes.length < 14 || !/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) throw new Error('GIF_INVALID');
  const width = bytes.readUInt16LE(6), height = bytes.readUInt16LE(8);
  if (!width || !height || width > 4096 || height > 4096) throw new Error('GIF_INVALID');
  return `data:image/gif;base64,${bytes.toString('base64')}`;
}
module.exports = { MAX_BYTES, mediaUrl, slimGif, gifData };
