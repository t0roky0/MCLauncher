// New Year on the site: the launcher's pixel garland.
// On from 1 December to 14 January (the visitor's clock), then gone by itself.
'use strict';
(function () {
  const host = document.querySelector('.garland');
  const season = () => { const d = new Date(); return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 14); };
  if (!host || !season()) { if (host) host.remove(); return; }

  // the same geometry as the launcher's garland (renderer/js/holiday.js)
  const draw = () => {
    const width = Math.round(host.getBoundingClientRect().width);
    if (!width) return;
    const P = 3, count = Math.ceil(width / P), span = count / Math.max(1, Math.round(width / 450));
    const colors = ['#ff4d55', '#ffd23f', '#45b8ff', '#4fe08c'];
    const wy = (x) => 3 + Math.round(8 * Math.sin(Math.PI * (x % span) / span));
    let svg = '';
    const rect = (x, y, w, h, c, o = 1) => `<rect x="${x * P}" y="${y * P}" width="${w * P}" height="${h * P}" fill="${c}" fill-opacity="${o}"/>`;
    for (let x = 0; x < count; x++) {
      const y = wy(x), prev = x ? wy(x - 1) : y;
      svg += rect(x, Math.min(y, prev), 1, Math.abs(y - prev) + 1, '#2c2c30');
    }
    for (let x = 8, i = 0; x < count - 6; x += 18, i++) {
      const y = wy(x) + 1, c = colors[i % 4], tilt = i % 2 ? -1 : 1, delay = -(i % 5) * 0.83;
      const cx = tilt > 0 ? x + 2.5 : x - 1.5, cy = y + 2.5;
      svg += `<g class="g-glow" style="animation-delay:${delay}s">`;
      for (const [r, o] of [[4.3, 0.1], [3.1, 0.14]])
        for (let j = Math.floor(cy - r); j <= cy + r; j++)
          for (let k = Math.floor(cx - r); k <= cx + r; k++)
            if (Math.hypot(k + 0.5 - cx, j + 0.5 - cy) <= r) svg += rect(k, j, 1, 1, c, o);
      svg += `</g>${rect(x, y, 1, 1, '#45454b')}<g class="g-lamp" style="animation-delay:${delay}s">`;
      for (const [dx, dy, w] of [[1, 1, 2], [1, 2, 3], [2, 3, 3], [3, 4, 1]]) svg += rect(tilt > 0 ? x + dx : x - dx - w + 1, y + dy, w, 1, c);
      svg += '</g>';
    }
    host.innerHTML = `<svg width="${width}" height="60" shape-rendering="crispEdges">${svg}</svg>`;
  };
  new ResizeObserver(draw).observe(host);

})();
