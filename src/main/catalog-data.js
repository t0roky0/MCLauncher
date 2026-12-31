'use strict';
const norm = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function sameProject(a, b) {
  if (a.source === b.source) return a.id === b.id;
  // Never identify a mod by its display name alone (ports and forks share names).
  if (!norm(a.slug) || norm(a.slug) !== norm(b.slug) || norm(a.title) !== norm(b.title)) return false;
  const authors = x => (x.authors || [x.author]).map(norm).filter(Boolean);
  return authors(a).some(x => authors(b).includes(x));
}
function mergeHits(hits) {
  const groups = [];
  for (const hit of hits) {
    const variants = hit.variants || [hit];
    const found = groups.find(g => g.variants.some(a => variants.some(b => sameProject(a, b))));
    if (found) {
      for (const v of variants) if (!found.variants.some(x => x.id === v.id && x.source === v.source)) found.variants.push(v);
    } else groups.push({ ...hit, variants: [...variants] });
  }
  return groups;
}
function compare(a, b, sort) {
  if (sort === 'newest' || sort === 'updated') { const field = sort === 'newest' ? 'created' : 'updated'; return (Date.parse(b[field]) || 0) - (Date.parse(a[field]) || 0); }
  return (b.downloads || 0) - (a.downloads || 0);
}
module.exports = { mergeHits, sameProject, compare };
