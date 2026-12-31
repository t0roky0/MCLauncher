import { h } from './dom.js';
import calendar from '../../main/holiday.js';

export function syncHolidayCalendar() {
  document.documentElement.classList.toggle('new-year-season', calendar.newYear().active);
}
let watching = false;
export function watchHolidayCalendar() {
  syncHolidayCalendar();
  if (watching) return;
  watching = true;
  setInterval(syncHolidayCalendar, 60000);
  document.addEventListener('visibilitychange', syncHolidayCalendar);
  window.addEventListener('focus', syncHolidayCalendar);
}

// Pixel geometry and light rings adapted from the user's pixel_garland_even_light.html.
export function garland() {
  const host = h('div.pixel-garland', { 'aria-hidden': 'true' });
  const draw = () => {
    const width = Math.round(host.getBoundingClientRect().width);
    if (!width) return;
    const P = 3, count = Math.ceil(width / P), span = count / 3;
    const colors = ['#ff4d55', '#ffd23f', '#45b8ff', '#4fe08c'];
    const wy = x => 3 + Math.round(8 * Math.sin(Math.PI * (x % span) / span));
    let svg = '';
    const rect = (x,y,w,h,color,opacity=1) => '<rect x="'+x*P+'" y="'+y*P+'" width="'+w*P+'" height="'+h*P+'" fill="'+color+'" fill-opacity="'+opacity+'"/>';
    for (let x=0; x<count; x++) {
      const y=wy(x), previous=x?wy(x-1):y;
      svg += rect(x,Math.min(y,previous),1,Math.abs(y-previous)+1,'#2c2c30');
    }
    for (let x=8,i=0; x<count-6; x+=18,i++) {
      const y=wy(x)+1,c=colors[i%4],tilt=i%2?-1:1,delay=-(i%5)*.83;
      const cx=tilt>0?x+2.5:x-1.5,cy=y+2.5;
      svg += '<g class="garland-glow" style="animation-delay:'+delay+'s">';
      for (const [radius,opacity] of [[4.3,.1],[3.1,.14]])
        for (let j=Math.floor(cy-radius);j<=cy+radius;j++)
          for (let k=Math.floor(cx-radius);k<=cx+radius;k++)
            if (Math.hypot(k+.5-cx,j+.5-cy)<=radius) svg+=rect(k,j,1,1,c,opacity);
      svg+='</g>'+rect(x,y,1,1,'#45454b');
      svg+='<g class="garland-lamp" style="animation-delay:'+delay+'s">';
      for (const [dx,dy,w] of [[1,1,2],[1,2,3],[2,3,3],[3,4,1]])
        svg+=rect(tilt>0?x+dx:x-dx-w+1,y+dy,w,1,c);
      svg+='</g>';
    }
    host.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="60" shape-rendering="crispEdges">'+svg+'</svg>';
  };
  new ResizeObserver(draw).observe(host);
  return host;
}
