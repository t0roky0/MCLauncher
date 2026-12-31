// Pure poses shared by playback and thumbnails. Coordinates are skin pixels;
// negative arm X raises the hand forward, positive head X looks down.
const PI = Math.PI;
const { sin, cos, abs, max, min, sqrt, acos, asin, atan2 } = Math;
const CAPE = PI * .06;
const bend = (lx=0,lz=0,rx=0,rz=0) => ({left:{x:lx,z:lz},right:{x:rx,z:rz}});
const smooth = x => { x=max(0,min(1,x));return x*x*(3-2*x); };
const windowed = (t,a,b,c,d) => smooth((t-a)/(b-a))*(1-smooth((t-c)/(d-c)));

// Solve the actual arm: shoulder -> elbow (offset sideways, 4 down),
// then 6 pixels to the hand. This keeps hands at the face, not inside it.
function handAt(s, side, x, y, z, weight=1) {
  const arm=s[side+'Arm'], offset=(side==='left'?1:-1)*(s.slim?.5:1);
  const dx=x-arm.position.x, dy=y-arm.position.y, dz=z-arm.position.z;
  const elbow=-acos(max(-.98,min(.98,(dx*dx+dy*dy+dz*dz-offset*offset-52)/48)));
  const ly=-4-6*cos(elbow), lz=-6*sin(elbow), radius=sqrt(offset*offset+ly*ly);
  const rz=asin(max(-.98,min(.98,dx/radius)))-atan2(offset,-ly);
  const turnedY=offset*sin(rz)+ly*cos(rz);
  let rx=atan2(dz,dy)-atan2(lz,turnedY);
  if(rx < -PI)rx+=2*PI;
  if(rx > PI)rx-=2*PI;
  arm.rotation.set(rx*weight,0,rz*weight);
  return {x:elbow*weight,z:0};
}

// Skin joints are siblings, so rotate their positions as well as their angles.
// Pivot at the waist; the head and shoulders stay attached during a bow.
function leanFromHips(p, angle) {
  for(const part of [p.skin.body,p.skin.head,p.skin.leftArm,p.skin.rightArm]) {
    const y=part.position.y+12, z=part.position.z;
    part.position.y=-12+y*cos(angle)-z*sin(angle);
    part.position.z=y*sin(angle)+z*cos(angle);
    part.rotation.x+=angle;
  }
  // The cape belongs to the player, eight pixels above the skin's origin.
  const origin=p.skin.position?.y ?? 8;
  const y=p.cape.position.y-origin+12, z=p.cape.position.z;
  p.cape.position.y=origin-12+y*cos(angle)-z*sin(angle);
  p.cape.position.z=y*sin(angle)+z*cos(angle);
  p.cape.rotation.x+=angle;
}

export const EMOTES = {
  sixseven: {
    duration:4.8, still:.75,
    pose(p,t) {
      const s=p.skin, beat=t*PI/.6, a=sin(beat), bob=.5-.5*cos(beat*2);
      // Open forearms alternate like a pair of scales, below the shoulders.
      const left=handAt(s,'left',7.1,-4.1+1.45*a,6.5);
      const right=handAt(s,'right',-7.1,-4.1-1.45*a,6.5);
      s.head.rotation.set(-.04+.035*bob,-.11*a,-.035*a);
      s.body.rotation.y=.045*sin(beat-.3);
      s.leftLeg.rotation.z=.04;s.rightLeg.rotation.z=-.04;
      p.rotation.z=.025*a;p.position.x=.2*a;
      p.cape.rotation.x=CAPE+.035*bob;
      return {left,right};
    },
  },
  salute: {
    duration:3.6, still:1.25,
    pose(p,t) {
      const s=p.skin, raised=windowed(t,.12,.65,2.65,3.25);
      const wave=sin((t-.65)*PI*4)*windowed(t,.65,.9,2.3,2.65);
      // Friendly wave: the hand clears the side of the head, elbow below it.
      s.rightArm.rotation.set(-.12*raised,0,(-1.65+.06*wave)*raised);
      s.leftArm.rotation.z=.06;
      s.head.rotation.set(-.045*raised,-.08*raised,-.055*raised);
      p.rotation.z=-.025*raised;
      p.cape.rotation.x=CAPE;
      return bend(-.08,0,-.12*raised,(-1.15+.33*wave)*raised);
    },
  },
  facepalm: {
    duration:4.2, still:1.7,
    pose(p,t) {
      const s=p.skin, hold=windowed(t,.2,.95,2.95,3.8);
      const sigh=windowed(t,1.05,1.5,2,2.8);
      s.head.rotation.x=.12*hold;
      // Palm in front of the forehead; follow the small disappointed head turn.
      const shake=.065*sin((t-1.1)*5)*sigh;
      s.head.rotation.y=shake;
      const right=handAt(s,'right',-.8+4*shake,3.7,6.6,hold);
      s.leftArm.rotation.set(.06*sigh,0,.05);
      leanFromHips(p,.055*sigh);
      p.cape.rotation.x+=CAPE;
      return {left:{x:-.08,z:0},right};
    },
  },
  bow: {
    duration:4, still:1.7,
    pose(p,t) {
      const s=p.skin, dip=windowed(t,.35,1.35,2.05,3.5);
      // Formal bow with hands beside the thighs. Keep the elbows outside
      // the torso throughout the waist rotation, including the return.
      s.leftArm.rotation.set(-.08*dip,0,.08*dip);
      s.rightArm.rotation.set(-.08*dip,0,-.08*dip);
      s.head.rotation.x=.1*dip;
      leanFromHips(p,.6*dip);
      p.cape.rotation.x+=CAPE+.12*dip;
      return bend(-.08*dip,0,-.08*dip,0);
    },
  },
  floss: {
    duration:8, still:.3,
    pose(p,t) {
      // Restore the original sweep and its slower 1.6-cycle/second timing.
      const s=p.skin, beat=t*PI*3.2, a=sin(beat), b=sin(beat*.5);
      s.leftArm.rotation.set(b*.7,0,-a*.95+.15);
      s.rightArm.rotation.set(b*.7,0,-a*.95-.15);
      s.body.rotation.set(0,-b*.18,a*.13);
      s.leftLeg.rotation.z=.13+a*.1;
      s.rightLeg.rotation.z=-.13+a*.1;
      s.head.rotation.z=-a*.09;
      p.cape.rotation.x=CAPE+abs(a)*.1;
      return bend(-.18,0,-.18,0);
    },
  },
  shy: {
    duration:4.8, still:1.6,
    pose(p,t) {
      const s=p.skin, hold=windowed(t,.15,.75,3.7,4.45), sway=sin(t*2.1);
      // Hands meet low in front; shoulders draw in, gaze drops away.
      const left=handAt(s,'left',1.5,-10,4,hold);
      const right=handAt(s,'right',-1.5,-10,4.4,hold);
      s.head.rotation.set(.35*hold,(.17+.08*sway)*hold,.07*hold);
      s.rightLeg.rotation.set(-.045*hold,-.1*hold,.02*hold);
      s.leftLeg.rotation.z=.035*hold;
      p.rotation.z=.018*sway*hold;
      leanFromHips(p,.035*hold);
      p.cape.rotation.x+=CAPE;
      return {left,right};
    },
  },
  think: {
    duration:4.8, still:1.7,
    pose(p,t) {
      const s=p.skin, hold=windowed(t,.2,.85,3.6,4.4);
      const glance=windowed(t,1.4,2,2.6,3.3);
      s.head.rotation.set(.07*hold,-.12*glance,.055*hold);
      // Raise the upper arm forward, then turn the forearm toward the chin.
      // The elbow stays outside the ribs; the spare hand rests at the side.
      const lift=windowed(t,.2,.65,3.9,4.4);
      const turn=windowed(t,.55,1.15,3.45,3.95);
      const curl=windowed(t,.45,.95,3.6,4.15);
      s.rightArm.rotation.set(-.9*lift,1*turn,-.4*lift);
      s.rightArm.position.x-=.55*lift;
      s.rightArm.position.z+=.25*lift;
      s.leftArm.rotation.set(0,0,.055*hold);
      s.head.rotation.x+=.035*sin(t*2)*hold;
      p.cape.rotation.x=CAPE;
      return bend(-.06*hold,0,-1.6*curl,0);
    },
  },
};

export const EMOTE_IDS = Object.keys(EMOTES);

export function envelope(t,duration) {
  const x=max(0,min(1,t/.28,(duration-t)/.4));
  return x*x*(3-2*x);
}
