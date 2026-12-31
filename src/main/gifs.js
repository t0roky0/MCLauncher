'use strict';
const { MAX_BYTES, mediaUrl, slimGif, gifData } = require('./gif-data');
const { keys } = require('./catalog-keys');
async function search(options = {}) {
  const key = options.scope === 'lobby' ? keys().giphyLobby : keys().giphyDm;
  if (!key) return { configured: false, items: [], next: null };
  const query = String(options.query || '').trim().slice(0, 120);
  const offset = Math.min(4999, Math.max(0, Math.floor(Number(options.offset) || 0)));
  const qs = new URLSearchParams({ api_key: key, limit: '24', offset: String(offset), rating: 'pg', lang: options.lang === 'en' ? 'en' : 'ru' });
  if (query) qs.set('q', query);
  try {
    const r = await require('./net').getJson(`https://api.giphy.com/v1/gifs/${query ? 'search' : 'trending'}?${qs}`, { retries: 0, timeout: 12000 });
    const count = r.pagination?.count || 0;
    return { configured: true, items: (r.data || []).map(slimGif).filter(Boolean), next: count && offset + count < Math.min(5000, r.pagination.total_count) ? offset + count : null };
  } catch (e) { throw new Error(e.status === 429 ? 'GIF_RATE_LIMIT' : 'GIF_UNAVAILABLE'); }
}
// Bounded download, redirect validation and signature check before entering chat transport.
async function download(value, fetcher = (...args) => require('electron').net.fetch(...args)) {
  let url = mediaUrl(value);
  if (!url) throw new Error('GIF_INVALID');
  const signal = AbortSignal.timeout(15000);
  for (let redirects = 0; redirects < 4; redirects++) {
    const response = await fetcher(url, { signal, redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      url = mediaUrl(new URL(response.headers.get('location') || '', url).href);
      if (!url) throw new Error('GIF_INVALID');
      continue;
    }
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES) { await response.body?.cancel(); throw new Error('GIF_UNAVAILABLE'); }
    const chunks = []; let size = 0;
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        size += chunk.length;
        if (size > MAX_BYTES) throw new Error('GIF_TOO_LARGE');
        chunks.push(Buffer.from(chunk));
      }
    } finally { await reader.cancel().catch(() => {}); }
    return gifData(Buffer.concat(chunks));
  }
  throw new Error('GIF_UNAVAILABLE');
}
module.exports = { search, download };
