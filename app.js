// The launcher's pixel icons. The colour is theme.js, the snow assets/js/sky.js.
'use strict';

// 9x9 pixel art from the launcher (icons.js): '#' the colour, '+' lighter, ':' darker
const ICONS = {
  friends: '........./.##...##./.##...##./........./####.####/####.####/####.####/####.####/.........',
  headset: '..#####../.#.....#./#.......#/#.......#/##.....##/###...###/###...###/###...###/.##...##.',
  block: '...###.../.#######./#########/++#####::/++++#::::/+++++::::/+++++::::/.++++:::./...++:...',
  download: '....#..../....#..../....#..../.#..#..#./..#.#.#../...###.../....#..../........./#########',
  star: '....#..../...###.../...###.../#########/.#######./..#####../..##.##../.##...##./.#.....#.',
  signal: '.......##/.......##/....##.##/....##.##/.##.##.##/.##.##.##/.##.##.##/........./.........',
  java: '...#.#.../..#.#..../........./#######../#.....###/#.....#.#/#.....###/.#...#.../..###....',
  left: '........./......#../.....##../....##.../...##..../....##.../.....##../......#../.........',
  wings: '........./#.......#/##.....##/###...###/####.####/#########/.###.###./..#...#../.........',
  key: '........./.###...../#...#..../#...#####/#...#####/.###..#.#/......#.#/........./.........',
  image: '#########/#.......#/#.....#.#/#..#....#/#.###...#/#######.#/#########/........./.........',
  search: '..###..../.#...#.../#.+...#../#.....#../#.....#../.#...#.../..###.#../.......#./........#',
  bug: '.#.....#./..#.#.#../...###.../#.##+##.#/.###+###./#.##+##.#/.###+###./#.##+##.#/...###...',
  check: '........./........#/.......##/#.....##./##...##../.##.##.../..###..../...#...../.........',
  drag: '........./........./..#...#../.##...##./#########/.##...##./..#...#../........./.........',
};
const TONE = { '#': 1, '+': 0.55, ':': 0.28 };

function pixelSvg(name) {
  const rows = (ICONS[name] || ICONS.star).split('/');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${rows[0].length} ${rows.length}`);
  svg.setAttribute('class', 'px');
  svg.setAttribute('aria-hidden', 'true');
  const paths = {};
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (TONE[ch]) paths[ch] = (paths[ch] || '') + `M${x} ${y}h1v1h-1z`;
  }));
  for (const [ch, d] of Object.entries(paths)) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'currentColor');
    if (TONE[ch] < 1) p.setAttribute('opacity', TONE[ch]);
    svg.appendChild(p);
  }
  return svg;
}

for (const el of document.querySelectorAll('i[data-i]')) el.replaceWith(pixelSvg(el.dataset.i));

// the header's name and Download appear once the hero's button has scrolled away
(function () {
  const header = document.querySelector('.top');
  const button = document.querySelector('.hero .btn');
  const update = () => header.classList.toggle('scrolled', button.getBoundingClientRect().bottom < header.offsetHeight);
  addEventListener('scroll', update, { passive: true });
  addEventListener('resize', update);
  update();
})();
