'use strict';
const mr = require('./modrinth');
const cf = require('./curseforge');
const { compare } = require('./catalog-data');
async function search(q) {
  const source = q.type && q.type !== 'mod' ? 'modrinth' : q.source || 'all';
  const warnings = [], cursor = { modrinth: 0, curseforge: 0, ...q.cursor };
  const names = source === 'all' ? ['modrinth', 'curseforge'] : [source];
  const results = await Promise.all(names.map(async name => {
    if (name === 'curseforge' && !cf.configured()) { warnings.push('curseforge-key'); return { name, hits: [], total: 0 }; }
    try {
      const options = { ...q, offset: q.cursor ? cursor[name] : q.offset || 0 };
      const r = name === 'curseforge' ? await cf.search(options) : await require('./net').getJson(mr.searchUrl(options), { retries: 1, timeout: 15000 }).then(r => ({ hits: (r.hits || []).map(mr.slimHit), total: r.total_hits || 0 }));
      if (r.warning) warnings.push(r.warning);
      return { name, ...r };
    } catch { warnings.push(`${name}-offline`); return { name, hits: [], total: 0 }; }
  }));
  const consumed = Object.fromEntries(names.map(name => [name, 0]));
  const out = [], limit = Math.max(1, Math.min(50, q.limit || 24));
  while (out.length < limit) {
    const available = results.filter(r => r.hits[consumed[r.name]]);
    if (!available.length) break;
    const selected = q.index === 'relevance' ? available[out.length % available.length] : available.sort((a,b) => compare(a.hits[consumed[a.name]], b.hits[consumed[b.name]], q.index))[0];
    out.push(selected.hits[consumed[selected.name]++]);
  }
  for (const name of names) cursor[name] = (q.cursor ? Number(cursor[name]) || 0 : q.offset || 0) + consumed[name];
  return { hits: out, total: results.reduce((n,r) => n + r.total, 0), cursor, hasMore: results.some(r => cursor[r.name] < r.total), warnings };
}
module.exports = { search };
