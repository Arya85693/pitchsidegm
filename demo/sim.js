// The two sides from the game's data: this season's league numbers for each club (ranked
// 0-1 against the other 19) and each starter's tendencies (ranked 0-1 against players in his position).
const DATA=/*DATA*/null;
const V=THREE.Vector3,DIR=[1,-1];
// Where each slot stands in its side's own frame: x up the pitch (own goal line at -52.5), z to its right.
const BASE={GK:[-50,0],RB:[-31,21],RCB:[-35,8],LCB:[-35,-8],LB:[-31,-21],DM:[-24,0],RCM:[-18,11],LCM:[-18,-11],
 RDM:[-23,7],LDM:[-23,-7],AM:[-12,0],RW:[-9,23],LW:[-9,-23],ST:[-5,0]};
// With the ball: how far each slot moves up and across. Full-backs push on, wingers hold the width,
// the centre-backs split.
const ATT={GK:[0,0],RB:[16,5],LB:[16,-5],RCB:[3,6],LCB:[3,-6],DM:[6,0],RCM:[14,-2],LCM:[14,2],RDM:[5,0],LDM:[5,0],AM:[14,0],RW:[14,5],LW:[14,-5],ST:[12,0]};

// A side's style, from its numbers: patience on the ball, dribbling, shooting, pressing, duels.
const TM=DATA.teams.map((t,i)=>{const q=t.identity.pct;return{side:i,short:t.short,keep:(q.possession+q.passes)/2,drib:q.dribbles,
 shots:q.shots,press:q.highRegains,duel:q.tacklesInts,long:q.longShare,open:q.xgAgainst,vertical:q.lineBreaks,
 invert:(q.possession+q.passes)/2>.85}});

// Calibration at team level: a side's patience (how much it values just keeping the ball) fitted so
// its share of the passes, i.e. possession, comes out at its real level against this opponent.
const TCAL=DATA.teams.map(t=>t.patience??1);window.simTCal=TCAL;
const GKKITS=[[0xf28c28,0x111111],[0xf5d90a,0x111111]];
const hexNum=h=>parseInt(h.slice(1),16);
function mk(T){const t=DATA.teams[T],kit=[hexNum(t.kit.shirt),hexNum(t.kit.shorts)],ink=t.kit.number;
 return t.xi.map((s,i)=>{const gk=s.slot==="GK";
  const mesh=player(gk?GKKITS[T][0]:kit[0],gk?GKKITS[T][1]:kit[1],i+T*5,s.num??"",gk?"#111":ink);mesh.rotation.order="YXZ";
  const tag=label(s.short);mesh.add(tag);
  const tend=s.tend||{};for(const k of["shoot","range","dribble","dribbleWin","create","longBall","lineBreak","passVolume","passSafe","tackle","intercept","press","recover","foul","sprint","xg"])if(tend[k]==null)tend[k]=.5;
  const[fx,fz]=BASE[s.slot],raw=s.raw||{};
  // How often he takes a man on rather than passing, from his real per-90 numbers.
  const a=raw.dribble,P=raw.passVolume&&raw.passSafe?raw.passVolume/(raw.passSafe/100):null;
  const takeOn=a!=null&&P?a/(a+P):.02+.1*tend.dribble;
  // How readily he pulls the trigger, from his real shots per 90 (a midfielder who shoots 3 a game
  // shoots when he gets a sight of goal; a centre-back who shoots .5 doesn't).
  const trigger=Math.min(1.5,Math.max(.5,Math.sqrt((raw.shoot??1.2)/1.6)));
  // Calibration (demo/calibrate.ts): small per-player factors fitted so that, over many simulated
  // matches, his shots, take-ons, passes and tackles come out at his real numbers.
  const cal=Object.assign({shoot:1,drib:1,pull:1,bite:1},s.calib||{});
  // His ratings in the game (0-100): pace, passing, dribbling, finishing, tackling, goalkeeping...
  const attrs=s.attrs||{},at=k=>attrs[k]??70;
  return{team:T,idx:gk?0:i,slot:s.slot,name:s.short,id:s.id,tend,takeOn,trigger,cal,st:{sh:0,dr:0,ps:0,tk:0,ch:0},at,pos:new V(fx*DIR[T],0,fz*DIR[T]),tgt:new V(),mesh,tag,ph:Math.random()*6,
   face:0,sp:6.4,stun:0,down:0,downKind:"",cool:0,dive:0,diveTo:null,diveSide:0,slide:0,slideDir:new V()}})}
// A name tag, shown only on the man on the ball (and, once it's passed, the man it's meant for).
function label(name){const c=document.createElement("canvas");c.width=256;c.height=64;const x=c.getContext("2d");
 const t=new THREE.CanvasTexture(c);
 const draw=()=>{x.clearRect(0,0,256,64);x.font="600 32px 'Barlow Condensed',sans-serif";const w=Math.min(244,x.measureText(name).width+28);
  x.fillStyle="rgba(5,12,9,.75)";x.beginPath();x.roundRect((256-w)/2,8,w,48,12);x.fill();
  x.fillStyle="#fff";x.textAlign="center";x.textBaseline="middle";x.fillText(name,128,33,232);t.needsUpdate=true};
 draw();document.fonts.ready.then(draw);
 const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthWrite:false,depthTest:false,sizeAttenuation:false}));
 sp.scale.set(.12,.03,1);sp.center.set(.5,0);sp.position.y=2.1;sp.renderOrder=10;sp.visible=false;return sp}
const home=mk(0),away=mk(1),teams=[home,away],all=[...home,...away];
const ball=new THREE.Mesh(new THREE.SphereGeometry(.24,16,12),new THREE.MeshLambertMaterial({color:0xffffff}));
ball.castShadow=true;scene.add(ball);

const SPEED={dribble:6.2,burst:7.8,run:8.4,press:7.6,jog:6.4,keeper:11};
const goalX=t=>52.5*DIR[t];
const flat=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const rnd=(a,b)=>a+Math.random()*(b-a);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const clampPitch=v=>{v.x=clamp(v.x,-50.5,50.5);v.z=clamp(v.z,-32.5,32.5);return v};
function nearest(list,pos,skip){let best=null,bd=1e9;for(const p of list){if(skip&&skip(p))continue;const d=flat(p.pos,pos);if(d<bd){bd=d;best=p}}return[best,bd]}
const outfield=q=>q.idx===0||q.stun>0; // skips keepers and anyone on the floor
const fx=(p,T)=>p.x*DIR[T]; // how far up the pitch, for side T
const best=(T,k,skip)=>teams[T].filter(p=>p.idx!==0&&!(skip&&skip(p))).sort((a,b)=>b.tend[k]-a.tend[k])[0];
const blank=()=>({xg:0,passes:0,shots:0,onTarget:0,goals:0,tackles:0,intercepts:0,fouls:0,corners:0,offsides:0,dribbles:0,poss:0});
const stats=window.stats=[blank(),blank()];
let kp=null,att=0,carrier=null,lastTouch=null,named=null,ballState="held",think=0,burst=0,phase="play",wait=0,afterDead=null,
 score=[0,0],clock=0,pressers=[],counter=0,setPiece=null;
const dir=new V(1,0,0),hold=new V();
const fly={from:new V(),to:new V(),t:0,dur:1,loft:0,recv:null,kind:"",outcome:"",steal:false,cross:false,offside:false,header:false};
const poss=document.getElementById("poss"),hs=document.getElementById("hs"),as=document.getElementById("as"),flash=document.getElementById("flash"),clk=document.getElementById("clock");
const say=t=>{poss.textContent=t};

// The score and the clock change a side: a lead late on means keep the ball and sit deeper; behind,
// press and push up. (A default for now: the game-state data per club isn't in yet.)
function mood(T){const d=score[T]-score[1-T],late=clock>60,s=TM[T];
 if(late&&d>0)return{keep:Math.min(1,s.keep+.15),press:s.press*.6,push:-5};
 if(late&&d<0)return{keep:s.keep*.75,press:Math.min(1,s.press+.25),push:7};
 return{keep:s.keep,press:s.press,push:0}}

function give(p,why){const changed=p.team!==att,prev=lastTouch;
 if(changed){for(const q of teams[1-p.team])q.cool=Math.max(q.cool,.7);if(TM[1-p.team].press>.5)counter=3}
 carrier=p;att=p.team;lastTouch=named=p;ballState="held";burst=0;
 think=p.idx===0?rnd(1,1.6):rnd(.35,.8)*(1.2-.5*TM[att].keep);dir.set(DIR[att],0,0);
 if(why)say(why);else if(changed&&p!==prev)say(`${p.name} wins it`)}
function launch(kind,to,recv,loft){
 fly.from.copy(ball.position).setY(ball.position.y-.24);fly.to.copy(to);fly.recv=recv;fly.kind=kind;fly.t=0;
 fly.steal=fly.cross=fly.offside=fly.header=false;
 const d=flat(fly.from,to),sp=kind==="shot"?27:kind==="loose"?11:(d>26?21:17);
 fly.dur=Math.max(.3,d/sp);fly.loft=loft||0;ballState=kind;carrier=null}
const loose=to=>launch("loose",to.setY(0),null,rnd(0,1.2));
function dead(t,fn){phase="dead";ballState="dead";carrier=null;wait=t;afterDead=fn}

// ---- How the man on the ball weighs his options ----
// Every option is worth what it adds to the chance of scoring: a shot its xG; a pass, a carry or a
// take-on the threat of where the ball ends up, if it gets there, less the cost of losing it there.
// The side's style and the player's tendencies tilt the choice; a little noise keeps it human.
const POST=3.66;
// A rating as a multiplier on mistakes: 75 is 1, 90 is .7, 60 is 1.3.
const err=v=>clamp(1+(75-v)/50,.6,1.5);
// Frame of side T: X up the pitch towards the goal it attacks (52.5), Z across.
const AX=(p,T)=>p.x*DIR[T];
// xG from a spot: the angle the goal makes and the distance (a standard open-play model).
function xgAt(p,T){const X=AX(p,T),dx=Math.max(.5,52.5-X),d=Math.hypot(dx,p.z);
 const ang=Math.abs(Math.atan2(p.z+POST,dx)-Math.atan2(p.z-POST,dx));
 return 1/(1+Math.exp(.11*d-1.25*ang+1.2))}
// How dangerous it is to have the ball at a spot (an expected-threat curve: about .01 at halfway,
// .04 at 25 m, .08 at 18 m, .15 at 12 m, less out wide), and what losing it there costs.
function threat(p,T){const X=AX(p,T),d=Math.hypot(Math.max(.5,52.5-X),p.z);
 return .008+.5*Math.exp(-d/10)*(.45+.55*(1-Math.min(1,Math.abs(p.z)/d)))}
const lossCost=(p,T)=>(.006+.8*threat(p,1-T))*(.5+1.2*mood(T).keep);
// Opponents between the ball and the goal mouth (keeper left out: he's always there).
function inLane(from,T){const X=AX(from,T),a1=Math.atan2(-POST-from.z,52.5-X),a2=Math.atan2(POST-from.z,52.5-X);
 return teams[1-T].filter(q=>{if(q.idx===0)return false;const qx=AX(q.pos,T);if(qx<=X)return false;
  const a=Math.atan2(q.pos.z-from.z,qx-X);return a>a1-.07&&a<a2+.07})}
// The shot as he'd see it: xG, less with men in the way or one on him.
// How much room a man has at a spot: a marker tight on him means he has to hold it up, not turn and go.
function freeAt(p,T,skip){let dm=99;for(const q of teams[1-T]){if(!outfield(q)||q===skip)continue;dm=Math.min(dm,flat(q.pos,p))}
 return .4+.6*clamp((dm-1)/6,0,1)}
const goalDist=(p,T)=>Math.hypot(Math.max(.5,52.5-AX(p,T)),p.z);
function shotXg(c,T){const lane=inLane(c.pos,T),[,pd]=nearest(teams[1-T],c.pos,outfield);
 let x=xgAt(c.pos,T)*(lane.length===0?1.6:lane.length===1?.8:.55)*(pd<1.5?.7:1);
 return Math.min(.75,x)}
// Chance a carry of a few metres towards goal keeps the ball: men in front, close, take it off him.
function carryKeep(c,T,ahead){let risk=0;
 for(const q of teams[1-T]){if(q.stun>0)continue;const v=q.pos.clone().sub(c.pos).setY(0),d=v.length();if(d>14)continue;
  const cos=v.dot(ahead)/(d||1);if(cos<.45)continue;risk+=(q.idx===0?.3:.65*q.at("tackling")/75)*Math.exp(-d/5)}
 return clamp(1-risk*err(c.at("dribbling")),.1,.98)}
// Where to play a team-mate in: ahead of him along his run, so he meets it at full speed.
function passSpot(c,q){const d=flat(c.pos,q.pos),t=d/(d>26?21:17),run=q.tgt.clone().sub(q.pos).setY(0),rl=run.length();
 const to=q.pos.clone().setY(0);
 if(rl>1)to.addScaledVector(run.normalize(),Math.min(rl,8.4*t*.9));else to.x+=DIR[q.team]*1;
 return clampPitch(to)}
// The risk on a pass: cut out by a man near its line (a lofted ball goes over), beaten to it at the
// far end, or simply astray.
function passRisk(c,to,lofted,rc){const T=c.team,tn=c.tend,ax=to.x-c.pos.x,az=to.z-c.pos.z,L=ax*ax+az*az||1;let cut=0,who=null,wv=0;
 for(const q of teams[1-T]){if(outfield(q))continue;
  if(!lofted){const u=((q.pos.x-c.pos.x)*ax+(q.pos.z-c.pos.z)*az)/L;
   if(u>.12&&u<.95){const dp=Math.hypot(q.pos.x-(c.pos.x+ax*u),q.pos.z-(c.pos.z+az*u)),v=(.25+.5*q.tend.intercept)*Math.exp(-dp*dp/2.4);cut+=v;if(v>wv){wv=v;who=q}}}
  // At the far end: a ball in the air is a header to win (his aerial rating against the receiver's).
  const de=flat(q.pos,to),air=lofted&&rc?clamp(1+(q.at("aerial")-rc.at("aerial"))/60,.6,1.5):1,
   v2=(lofted?.45*air:.42)*Math.exp(-de*de/(lofted?10:6));cut+=v2;if(v2>wv){wv=v2;who=q}}
 const gain=clamp((AX(to,T)-AX(c.pos,T))/20,0,1);
 const e=err(c.at("passing"));
 return{cut:clamp(cut*(1.1-.3*tn.passSafe)*(.5+.5*err(c.at("vision"))),0,.9),astray:((1-tn.passSafe)*(.07+.06*gain)+(lofted?.15*(1.25-tn.longBall):0))*e,who}}
function options(){const c=carrier,T=att,tn=c.tend,m=mood(T),keeper=c.idx===0,opts=[];
 const toG=new V(goalX(T),0,0).sub(c.pos).setY(0).normalize();
 if(!keeper){
  // Shoot.
  // From outside the box, whether he hits it is his range (from how little xG his shots carry: Valverde
  // shoots from 25 yards, a poacher doesn't) and his long-shot rating.
  const x=shotXg(c,T),gd=goalDist(c.pos,T),far=gd>18?(.2+1.7*tn.range)*(.6+.8*c.at("longShots")/100):1;
  // A shot is worth a bit more than its xG: saves and blocks win corners and rebounds.
  if(x>.004)opts.push({k:"shoot",v:(x*(.85+.6*tn.shoot)*c.trigger*c.cal.shoot+.007)*far-.006*m.keep*TCAL[T],x});
  // Carry it on, or take the man in front on.
  const keep=carryKeep(c,T,toG),next=clampPitch(c.pos.clone().addScaledVector(toG,4+8*keep));
  opts.push({k:"carry",v:(keep*threat(next,T)-(1-keep)*lossCost(c.pos,T))*(.85+.3*tn.dribble),keep});
  const[nd,pd]=nearest(teams[1-T],c.pos,outfield);
  if(nd&&pd<3.5&&(nd.pos.clone().sub(c.pos).setY(0).dot(toG))>0){const beat=clamp(.3+.45*tn.dribbleWin+.25*(c.at("dribbling")-nd.at("tackling"))/30,.1,.9),past=clampPitch(c.pos.clone().addScaledVector(toG,8));
   opts.push({k:"takeOn",v:(beat*threat(past,T)*freeAt(past,T,nd)-(1-beat)*lossCost(c.pos,T))*(.5+.6*tn.dribble)*(.7+3*c.takeOn)*c.cal.drib,nd})}
  // Cross from wide in the last third.
  // A cross also has value when it's cleared: corners and second balls.
  if(Math.abs(c.pos.z)>13&&AX(c.pos,T)>22){const box=teams[T].filter(q=>q!==c&&q.idx!==0&&AX(q.pos,T)>33&&Math.abs(q.pos.z)<14);
   if(box.length){const best=Math.max(...box.map(q=>xgAt(q.pos,T)));const win=clamp(.3+.07*box.length,0,.6)*(.8+.4*c.at("crossing")/100);
    opts.push({k:"cross",v:(win*.9*best+.012-(1-win)*.006)*(.7+.6*tn.create)*(.6+.8*c.at("crossing")/100)})}}}
 // Every pass on.
 const maxD=keeper?55:34+14*tn.longBall;
 for(const q of teams[T]){if(q===c||q.stun>0)continue;const d=flat(c.pos,q.pos);if(d<5||d>maxD)continue;
  const to=passSpot(c,q),lofted=flat(c.pos,to)>26,r=passRisk(c,to,lofted,q);
  let ok=(1-r.cut)*(1-r.astray);const line=offsideLine(T);if(AX(q.pos,T)>line+.5&&AX(q.pos,T)>AX(c.pos,T))ok*=.3;
  // In behind the line: the weight has to be perfect, defenders turn and chase, the keeper sweeps.
  // About a third come off; better for a line-breaking passer with vision.
  else if(AX(to,T)>line+1)ok*=clamp(.3+.25*tn.lineBreak+.15*(c.at("vision")-75)/25-(goalDist(to,T)<17?.1:0),.15,.6);
  const fwd=AX(to,T)-AX(c.pos,T);
  let v=ok*threat(to,T)*freeAt(to,T)*q.cal.pull-(1-ok)*lossCost(to,T)+ok*.008*m.keep*TCAL[T];
  // A creative passer looks forward; a direct side likes it long; nobody plays it back to the keeper lightly.
  if(fwd>8)v*=.85+.35*tn.create+.15*TM[T].vertical;if(lofted)v*=.8+.4*Math.max(TM[T].long,tn.longBall);if(q.idx===0)v-=.01;
  opts.push({k:"pass",v,q,to,lofted,r})}
 return opts}
function decide(){const c=carrier,opts=options();
 if(!opts.length){think=.3;return}
 // Pick the best, with a little noise: the same player won't always see the same thing.
 let best=null,bv=-1e9;for(const o of opts){const v=o.v+Math.abs(o.v)*normalish(.18)+normalish(.003);if(v>bv){bv=v;best=o}}
 if(window.onDecide)window.onDecide(c,best,opts);
 if(best.k==="shoot")return shoot(flat(c.pos,new V(goalX(att),0,0)),null,best.x);
 if(best.k==="carry"){think=AX(c.pos,att)>25?rnd(.25,.45):rnd(.45,.8);burst=0;return}
 if(best.k==="takeOn")return takeOn(best.nd);
 if(best.k==="cross"){if(!cross())think=.3;return}
 playPass(best)}
const normalish=sd=>(Math.random()+Math.random()+Math.random()-1.5)*sd*2;
function takeOn(nd){const c=carrier;stats[att].dribbles++;c.st.dr++;
 const toG=new V(goalX(att),0,0).sub(c.pos).setY(0).normalize(),side=new V(-toG.z,0,toG.x);
 if(side.dot(nd.pos.clone().sub(c.pos))>0)side.negate();
 dir.copy(toG).multiplyScalar(.6).addScaledVector(side,.8).normalize();burst=.8;think=.9}
// The second-last defender (keeper included) sets the offside line.
function offsideLine(T){const xs=teams[1-T].map(p=>fx(p.pos,T)).sort((a,b)=>b-a);return Math.max(xs[1],0)}
// To the best-placed team-mate. A patient side is happy to go sideways or back; a creative passer looks
// forward. Played ahead of him; a loose pass can go astray, and a ground pass can be cut out.
// Play the chosen pass: it may go astray, be cut out by the man who threatened it, or arrive.
function playPass(o){const c=carrier,T=att,{q,lofted,r}=o,to=o.to.clone();let recv=q,steal=false;
 const roll=Math.random();
 if(roll<r.astray){recv=null;to.add(new V(rnd(-8,8),0,rnd(-8,8)))}
 else if(roll<r.astray+r.cut*(1-r.astray)&&r.who){const w=r.who,ax=to.x-c.pos.x,az=to.z-c.pos.z,u=clamp(((w.pos.x-c.pos.x)*ax+(w.pos.z-c.pos.z)*az)/(ax*ax+az*az||1),.15,1);
  to.set(c.pos.x+ax*u,0,c.pos.z+az*u);recv=w;steal=true}
 const off=!steal&&recv&&AX(q.pos,T)>offsideLine(T)+.8&&AX(q.pos,T)>AX(c.pos,T);
 lastTouch=c;launch("pass",to,recv,lofted?flat(c.pos,to)*.11:0);fly.steal=steal;fly.offside=off&&Math.random()<.8;named=q;stats[T].passes++;c.st.ps++;kp=c;return true}
// For restarts and the keeper: the best pass by the same reckoning.
function pass(){const ps=options().filter(o=>o.k==="pass");if(!ps.length)return false;
 let best=ps[0];for(const o of ps)if(o.v+Math.abs(o.v)*normalish(.18)>best.v)best=o;return playPass(best)}
// A cross: to a runner in the box, lofted.
function cross(){const c=carrier,box=teams[att].filter(q=>q!==c&&q.idx!==0&&fx(q.pos,att)>30&&Math.abs(q.pos.z)<14);
 if(!box.length)return false;const r=box.sort((a,b)=>xgAt(b.pos,att)-xgAt(a.pos,att))[Math.random()<.7?0:Math.floor(Math.random()*box.length)];
 const to=new V(goalX(att)-DIR[att]*rnd(6,11),0,rnd(-5,5));
 lastTouch=c;launch("pass",to,r,rnd(3,4.5));fly.cross=true;named=r;stats[att].passes++;c.st.ps++;kp=c;say(`${c.name} crosses`);return true}
function shoot(dg,kind,xg){const c=carrier||lastTouch,gx=goalX(att),d=DIR[att],k=teams[1-att][0];stats[att].shots++;
 c.st.sh++;if(kp&&kp!==c&&kp.team===c.team)kp.st.ch++;kp=null;
 if(xg==null)xg=kind==="header"?Math.min(.5,.5*xgAt(c.pos,att)):kind==="fk"?.07:shotXg(c,att);stats[att].xg+=xg;
 // A defender in the way can block it: off him and behind for a corner, or loose in the box.
 const[bl,bd]=nearest(teams[1-att],c.pos,outfield);
 if(kind!=="fk"&&kind!=="header"&&bl&&bd<4&&inLane(c.pos,att).includes(bl)&&Math.random()<.4){lastTouch=named=bl;say(`${c.name}'s shot is blocked by ${bl.name}`);
  const s=Math.sign(c.pos.z)||1;loose(Math.random()<.4?new V(gx+d*2,0,s*rnd(5,16)):c.pos.clone().add(new V(d*rnd(2,6),0,rnd(-6,6))));return}
 // Scored at the rate of its xG, a good finisher a little more; of the rest, the better the chance
 // the likelier it's on target.
 const fin=goalDist(c.pos,att)>18?c.at("longShots"):c.at("finishing"),
  pg=clamp(xg*(1+(fin-75)/90)*(1-(k.at("goalkeeping")-78)/100),.005,.9),r=Math.random(),out=r<pg?"goal":r<pg+(1-pg)*(.32+.4*xg)?"save":"miss",s=Math.random()<.5?-1:1;
 let to;
 if(out==="goal")to=new V(gx+d*.9,rnd(.2,1.9),s*rnd(1.3,3.2));
 else if(out==="save")to=new V(gx-d*.9,rnd(.2,1.6),s*rnd(.4,2.8));
 else to=Math.random()<.6?new V(gx+d*4,rnd(.1,1.4),s*rnd(4.4,8)):new V(gx+d*4,rnd(2.9,4.2),rnd(-3,3));
 if(out!=="miss")stats[att].onTarget++;
 lastTouch=named=c;launch("shot",to,null,0);fly.outcome=out;
 // The keeper goes for it: gets there on a save, a fraction short on a goal, nowhere near a miss.
 const kz=out==="save"?to.z:out==="goal"?to.z*.45:clamp(to.z*.4,-3,3),dz=kz-k.pos.z;
 k.diveTo=new V(gx-d*1.1,0,kz);k.dive=fly.dur+.6;k.diveSide=Math.abs(dz)>1.2?Math.sign(dz)*-d:0;
 const xs=` (${xg.toFixed(2)} xG)`;say((kind==="header"?`${c.name} heads at goal`:kind==="fk"?`${c.name} goes for goal from the free kick`:`${c.name} shoots`)+xs)}
function tackle(c,pr){pr.cool=2;pr.slideDir.copy(c.pos).sub(pr.pos).setY(0).normalize();
 // A foul gives a free kick; close enough and central, a shot at goal.
 if(Math.random()<.12+.3*pr.tend.foul){stats[pr.team].fouls++;pr.slide=.3;pr.down=.6;pr.downKind="slide";c.stun=.9;c.down=.8;c.downKind="fall";
  const spot=c.pos.clone(),T=c.team;say(`Foul by ${pr.name}`);dead(1.6,()=>freeKick(T,spot));setPiece={kind:"fk",team:T,spot};return}
 const win=clamp(.35+.35*pr.tend.tackle-.3*c.tend.dribbleWin*(burst>0?1:.5)+.25*(pr.at("tackling")-c.at("dribbling"))/30,.05,.9);
 if(Math.random()<win){stats[pr.team].tackles++;pr.st.tk++;c.stun=.9;c.down=.6;c.downKind="fall";
  if(Math.random()<.35){pr.slide=.35;pr.down=.7;pr.downKind="slide";say(`Tackle by ${pr.name}`);lastTouch=named=pr;loose(c.pos.clone().add(new V(rnd(-5,5),0,rnd(-5,5))))}
  else{pr.slide=.15;give(pr,`Tackle by ${pr.name}`)}}
 else{pr.slide=.35;pr.stun=1.2;pr.down=1.1;pr.downKind="slide";say(`${c.name} skips past ${pr.name}`);burst=.7;think=Math.max(think,.5)}}

// Restarts. Each puts the ball down, picks the taker and lines everyone up (see roles()).
function restartTo(p,spot,why,t){ball.position.set(spot.x,.24,spot.z);p.pos.set(spot.x-DIR[p.team]*.6,0,spot.z);att=p.team;give(p,why);think=t}
function freeKick(T,spot){setPiece=null;const dg=flat(spot,new V(goalX(T),0,0));
 if(dg<28&&Math.abs(spot.z)<20){const tk=best(T,"shoot");restartTo(tk,spot,"Free kick",.1);shoot(dg,"fk")}
 else{const[tk]=nearest(teams[T],spot,q=>q.idx===0);restartTo(tk,spot,"Free kick",.9)}}
function throwIn(T,spot){setPiece=null;const[tk]=nearest(teams[T],spot,q=>q.idx===0);restartTo(tk,spot,"Throw-in",.8);hold.copy(spot)}
function corner(T,side){setPiece=null;const spot=new V(goalX(T)-DIR[T]*.5,0,side*33.5),tk=best(T,"create");stats[T].corners++;
 restartTo(tk,spot,"Corner",.2);if(!cross())think=.4}
function goalKick(T){setPiece=null;const k=teams[T][0];ball.position.set(k.pos.x,.24,k.pos.z);att=T;give(k,"Goal kick");think=1.3}
function kickoff(T){setPiece=null;for(const tm of teams)for(const p of tm){const[bx,bz]=BASE[p.slot];p.pos.set(bx*DIR[p.team],0,bz*DIR[p.team]);p.stun=p.down=p.dive=p.slide=0}
 for(const p of teams[1-T]){const r=Math.hypot(p.pos.x,p.pos.z);if(r<9.5)p.pos.multiplyScalar(9.5/Math.max(r,.1))}
 const s=teams[T].find(p=>p.slot==="ST");s.pos.set(-DIR[T]*.6,0,0);ball.position.set(0,.24,0);att=T;give(s,"Kick-off");think=.7}
// The ball out of play: a throw-in, a corner or a goal kick, against the side that touched it last.
function outOfPlay(){const b=ball.position,last=lastTouch?lastTouch.team:att;
 if(Math.abs(b.z)>34){const T=1-last,spot=new V(clamp(b.x,-50,50),0,Math.sign(b.z)*33.8);say("Throw-in");setPiece={kind:"throw",team:T,spot};dead(1.3,()=>throwIn(T,spot));return true}
 if(Math.abs(b.x)>52.5){const end=Math.sign(b.x),T=end===DIR[0]?0:1; // T attacks this end
  if(last!==T){say("Corner");const side=Math.sign(b.z)||1;setPiece={kind:"corner",team:T,side};dead(1.8,()=>corner(T,side))}
  else{say("Goal kick");dead(1.5,()=>goalKick(1-T))}return true}
 return false}

function arrive(){
 if(ballState==="pass"){const r=fly.recv;
  if(fly.offside&&r){stats[r.team].offsides++;say(`Offside: ${r.name}`);const T=1-r.team,spot=fly.to.clone();setPiece={kind:"fk",team:T,spot};dead(1.4,()=>freeKick(T,spot));return}
  if(r&&r.stun<=0&&flat(r.pos,fly.to)<2.6){
   const[q,qd]=nearest(teams[1-r.team],fly.to,outfield);
   if(fly.cross){// In the air: the defender may clear it; otherwise a header at goal.
    if(q&&qd<2.4&&Math.random()<.45+.2*q.tend.intercept){lastTouch=named=q;say(`Cleared by ${q.name}`);loose(Math.random()<.3?new V(goalX(r.team)+DIR[r.team]*2,0,(Math.sign(fly.to.z)||1)*rnd(4,14)):fly.to.clone().add(new V(-DIR[r.team]*rnd(12,22),0,rnd(-10,10))));return}
    carrier=null;lastTouch=named=r;att=r.team;return shoot(flat(r.pos,new V(goalX(att),0,0)),"header")}
   if(!fly.steal&&q&&qd<1.4&&qd<flat(r.pos,fly.to)+.5&&Math.random()<.45){stats[q.team].intercepts++;give(q,`${q.name} gets there first`);return}
   if(fly.steal){stats[r.team].intercepts++;give(r,`Intercepted by ${r.name}`)}else give(r)}
  else{const v=fly.to.clone().sub(fly.from).setY(0).normalize();loose(fly.to.clone().addScaledVector(v,4))}
  return}
 const sh=lastTouch,k=teams[1-att][0],d=DIR[att];
 if(fly.outcome==="goal"){stats[att].goals++;score[att]++;hs.textContent=score[0];as.textContent=score[1];
  flash.textContent="GOAL";flash.classList.add("on");say(`GOAL! ${sh.name}`);const t=1-att;dead(2.8,()=>kickoff(t))}
 else if(fly.outcome==="save"){
  if(Math.random()<.5)give(k,`Saved by ${k.name}`);
  else{say(`Parried by ${k.name}`);lastTouch=named=k;const s=Math.sign(fly.to.z)||1;
   // Half the parries go behind for a corner.
   loose(Math.random()<.5?new V(goalX(att)+d*2,0,s*rnd(6,14)):new V(goalX(att)-d*rnd(5,11),0,s*rnd(4,13)))}}
 else{say(fly.to.y>2.5?`${sh.name} fires over`:`${sh.name} shoots wide`);const t=1-att;dead(1.8,()=>goalKick(t))}}

// Everyone's place in the shape. With the ball: full-backs on, wingers wide, centre-backs split (a side
// that keeps the ball tucks its right-back into midfield). Without: back into a block that shifts to
// the ball, higher for a pressing side, looser for one that leaves gaps.
function shape(dt){const b=ball.position;
 teams.forEach((tm,T)=>{const d=DIR[T],s=TM[T],m=mood(T),attacking=T===att,bfx=b.x*d,bfz=b.z*d;
  let shift=clamp(bfx*.5,-14,22)+(attacking?6+m.push:-5+9*m.press+m.push*.4);
  for(const p of tm){p.sp=SPEED.jog;
   if(p.idx===0){p.tgt.set(-50.5*d,0,clamp(b.z*.15,-3,3));
    // Through on goal: the keeper comes out along the line to the ball to narrow the angle.
    const own=new V(-52.5*d,0,0),dist=flat(b,own);
    if(!attacking&&carrier&&carrier.team!==T&&dist<24&&inLane(carrier.pos,carrier.team).length===0){
     p.tgt.copy(own).addScaledVector(b.clone().sub(own).setY(0).normalize(),Math.min(.3*dist,6));p.sp=6.5}
    continue}
   let[x,z]=BASE[p.slot];
   if(attacking){let[ox,oz]=ATT[p.slot];if(s.invert&&p.slot==="RB"){ox=9;oz=-13}x+=ox;z+=oz;z+=(bfz-z)*.1}
   else z+=(bfz-z)*.32*(1-.45*s.open);
   x=clamp(x+shift,-49,47);
   // Beaten: the ball is nearer his goal than he is. He sprints back to get goal-side of it.
   if(!attacking&&ballState!=="dead"&&p.pos.x*d>bfx-1){x=Math.min(x,bfx-4);z+=(bfz-z)*.3;p.sp=SPEED.run}
   // In the final third: the No. 10 pushes up to the edge of the box, the eights arrive late, the
   // far winger tucks in; with the ball out wide near the box, runners attack near post, back post and
   // the penalty spot. Everyone but a man timing his run holds the line.
   if(attacking&&bfx>8){const sl=p.slot,wide=Math.abs(bfz)>14&&bfx>24,bs=Math.sign(bfz)||1;
    // The No. 10 lives between the lines; with the ball wide he holds the edge of the box for the
    // cut-back. An eight (or the far-side holding man in a 4-2-3-1) arrives late outside the box.
    if(sl==="AM"){x=Math.max(x,Math.min(bfx+4,35+4*p.tend.shoot));z+=(bfz*.35-z)*.4;if(wide){x=35+6*p.tend.shoot;z=-bs*3}}
    // Eights who score (Olmo, Fermín) arrive in the box: how far up comes from how much they shoot.
    else if(sl==="RCM"||sl==="LCM"){x=Math.max(x,Math.min(bfx-3,30+6*p.tend.shoot));z*=.7;if(wide&&Math.sign(z)!==bs){x=33+8*p.tend.shoot;z=-bs*(9-5*p.tend.shoot)}}
    else if((sl==="RDM"||sl==="LDM")&&Math.sign(z||1)!==bs){x=Math.max(x,Math.min(bfx-6,27));z*=.6}
    else if(sl.endsWith("W")){const near=Math.sign(z)===bs;x=Math.max(x,Math.min(bfx+5,41));
     if(!near){z=Math.sign(z)*(wide?5:12);if(wide)x=44}else z=Math.sign(z)*Math.min(Math.abs(z),wide&&Math.abs(bfz)<26?18:23)}
    else if(sl==="ST"&&wide){x=45;z=bs*2.5}
    if(sl!=="ST")x=Math.min(x,offsideLine(T)-.8);x=clamp(x,-49,47)}
   // Strikers and quick wingers play on the last defender, and every few seconds run in behind:
   // sometimes a beat too early.
   if(attacking&&(p.slot==="ST"||(p.slot.endsWith("W")&&p.tend.sprint>.5))){const line=offsideLine(T);
    p.runT=(p.runT??rnd(0,6))-dt;if(p.runT<0)p.runT=rnd(4.5,9);const running=p.runT<1.6;
    x=Math.max(x,running?line+1.5+3*(1.6-p.runT):line-1.2)}
   p.tgt.set(x*d,0,z*d)}
  // Near his own box a back four marks: the most dangerous runners each get the nearest defender,
  // goal-side and touch-tight, the rest hold the zone.
  if(!attacking&&bfx<12){const used=new Set();
   const runners=teams[1-T].filter(q=>q.idx!==0&&q!==carrier&&q.pos.x*d<-14).sort((a,b)=>a.pos.x*d-b.pos.x*d).slice(0,4);
   for(const q of runners){let best=null,bd=13;
    for(const p of tm){if(p.idx===0||used.has(p)||!/CB|B$|DM/.test(p.slot))continue;const dd=flat(p.pos,q.pos);if(dd<bd){bd=dd;best=p}}
    if(!best)continue;used.add(best);const sk=.8+.4*best.at("positioning")/100;
    best.tgt.set(q.pos.x-d*1.6/sk,0,q.pos.z*.92);best.sp=SPEED.run}}})}
// The jobs on top of the shape: press the man on the ball (two at a pressing side, more just after
// losing it), run onto passes, mark the receiver, chase a loose ball, line up for set pieces, keepers' dives.
function roles(dt){pressers=[];counter=Math.max(0,counter-dt);
 if(ballState==="held"&&carrier&&carrier.idx!==0){const T=1-att,c=carrier,g=DIR[att],m=mood(T);
  // A side only goes to the ball inside its pressing zone (how far up it presses comes from its ball
  // wins high up the pitch); outside it the nearest man stands off and screens.
  const engage=fx(c.pos,T)<45*m.press||counter>0;
  const n=engage?(m.press>.6?2:1)+(counter>0?1:0):1,used=new Set();
  for(let i=0;i<n;i++){const[p]=nearest(teams[T],c.pos,q=>outfield(q)||used.has(q));if(!p)break;used.add(p);
   if(i===0){if(engage)pressers.push(p);p.tgt.set(c.pos.x+g*(engage?2.2:7),0,c.pos.z*(engage?1:.8));p.sp=SPEED.press*(.9+.2*p.tend.press)}
   else{p.tgt.set(c.pos.x+g*(i===1&&n>2?1.5:5),0,c.pos.z+(i%2?3:-3));p.sp=SPEED.run-1}}}
 if(ballState==="pass"&&fly.recv){fly.recv.tgt.copy(fly.to);fly.recv.sp=SPEED.run*(.95+.1*fly.recv.tend.sprint);
  if(!fly.steal){const[m]=nearest(teams[1-fly.recv.team],fly.to,outfield);if(m){m.tgt.set(fly.to.x+DIR[fly.recv.team]*1.2,0,fly.to.z);m.sp=SPEED.press}}}
 if(ballState==="loose")for(const tm of teams){const[c]=nearest(tm,fly.to,outfield);if(c){c.tgt.set(ball.position.x,0,ball.position.z);if(fly.t<1)c.tgt.copy(fly.to);c.sp=SPEED.run}}
 if(setPiece)lineUp(setPiece);
 for(const tm of teams){const k=tm[0];if(k!==carrier&&k.dive>0&&k.diveTo){k.tgt.copy(k.diveTo);k.sp=SPEED.keeper}}}
function lineUp(sp){const T=sp.team,d=DIR[T];
 if(sp.kind==="corner"){// The big men and runners into the box, each with a marker goal-side; a couple stay back.
  const atk=teams[T].filter(p=>p.idx!==0).sort((a,b)=>(b.slot.includes("CB")||b.slot==="ST"?1:0)-(a.slot.includes("CB")||a.slot==="ST"?1:0)).slice(0,5);
  atk.forEach((p,i)=>{p.tgt.set((52.5-rnd(6,11))*d,0,(i-2)*2.6);p.sp=SPEED.run});
  const def=teams[1-T].filter(p=>p.idx!==0);
  atk.forEach((a,i)=>{const m=def[i+3];if(m){m.tgt.set(a.tgt.x+d*1,0,a.tgt.z+.6);m.sp=SPEED.run}});
  for(const m of def.slice(0,3))m.tgt.set((52.5-5)*d,0,rnd(-3,3));
  return}
 if(sp.kind==="fk"){// The other side stand 9 m off, the nearest few in a wall between the ball and the goal.
  const toG=new V(goalX(T),0,0).sub(sp.spot).setY(0).normalize(),wall=sp.spot.clone().addScaledVector(toG,9.15),side=new V(-toG.z,0,toG.x);
  const dg=flat(sp.spot,new V(goalX(T),0,0)),def=teams[1-T].filter(p=>p.idx!==0).sort((a,b)=>flat(a.pos,sp.spot)-flat(b.pos,sp.spot));
  def.forEach((p,i)=>{if(i<(dg<28?4:0)){p.tgt.copy(wall).addScaledVector(side,(i-1.5)*.7);p.sp=SPEED.run}
   else if(flat(p.tgt,sp.spot)<9.15)p.tgt.copy(sp.spot).addScaledVector(p.tgt.clone().sub(sp.spot).setY(0).normalize(),9.5)})}}
function carry(dt){const c=carrier;
 if(c.idx===0){c.tgt.copy(c.pos);hold.set(c.pos.x+DIR[att]*.45,1,c.pos.z)}
 else{
  if(burst>0)burst-=dt;
  else{const toG=new V(goalX(att),0,0).sub(c.pos).setY(0).normalize(),[nd,pd]=nearest(teams[1-att],c.pos,outfield);
   if(nd&&pd<6)toG.addScaledVector(c.pos.clone().sub(nd.pos).setY(0).normalize(),.7*(1-pd/6)).normalize();
   dir.lerp(toG,Math.min(1,dt*2.5)).normalize()}
  c.tgt.copy(c.pos).addScaledVector(dir,3);clampPitch(c.tgt);// In space a quick man runs with it nearly flat out; tight to a defender he slows to keep it close.
  const[,near]=nearest(teams[1-att],c.pos,outfield);
  c.sp=burst>0?SPEED.burst:near>5?SPEED.dribble+1.4*c.tend.sprint:SPEED.dribble;
  hold.set(c.pos.x+dir.x*.8,.24,c.pos.z+dir.z*.8);
  // A presser goes in now and then: a side that wins its duels does so more, a tackler more again.
  const pr=pressers[0],rate=(.25+.2*TM[1-att].duel)*(.6+.8*(pr?pr.tend.tackle:0));
  if(pr&&pr.cool<=0&&flat(pr.pos,c.pos)<2.6&&Math.random()<dt*rate*pr.cal.bite){tackle(c,pr);if(ballState!=="held")return}}
 // Under pressure a side that keeps the ball moves it on quicker.
 const pr=pressers[0],hot=pr&&flat(pr.pos,c.pos)<3.5?1+2*mood(att).keep:1;
 ball.position.lerp(hold,Math.min(1,dt*14));think-=dt*hot;if(think<=0)decide()}
function move(dt){const b=ball.position;
 for(const p of all){p.stun-=dt;p.down-=dt;p.cool-=dt;p.dive-=dt;p.slide-=dt;let moving=false;
  if(p.slide>0){p.pos.addScaledVector(p.slideDir,9*dt);moving=true}
  else if(p.stun<=0){const d=p.tgt.clone().sub(p.pos).setY(0),len=d.length();
   const pace=p.idx===0?1:clamp(.88+.24*(p.at("pace")-50)/50,.85,1.15);
   if(len>.05){p.pos.addScaledVector(d,Math.min(1,p.sp*pace*dt/len));moving=len>.3;if(moving)p.face=Math.atan2(d.x,d.z)}}
  if(p.idx===0&&p.dive>0)p.face=Math.atan2(DIR[p.team],0);
  else if(!moving&&p.stun<=0)p.face=Math.atan2(b.x-p.pos.x,b.z-p.pos.z);
  const r=p.mesh.rotation;let a=p.face-r.y;a=Math.atan2(Math.sin(a),Math.cos(a));r.y+=a*Math.min(1,dt*12);
  const rx=p.down>0?(p.downKind==="slide"?-1.25:1):0,rz=p.dive>0?p.diveSide*1.25:0,e=Math.min(1,dt*10);
  r.x+=(rx-r.x)*e;r.z+=(rz-r.z)*e;
  p.ph+=dt*(moving?11:2);p.mesh.position.set(p.pos.x,moving&&p.down<=0?Math.abs(Math.sin(p.ph))*.12:0,p.pos.z)}}

let running=!matchMedia("(prefers-reduced-motion: reduce)").matches,speed=1,namesOn=true;
const playB=document.getElementById("play"),speedB=document.getElementById("speed"),namesB=document.getElementById("names");
namesB.addEventListener("click",()=>{namesOn=!namesOn;namesB.setAttribute("aria-pressed",namesOn)});
playB.textContent=running?"Pause":"Play";
playB.addEventListener("click",()=>{running=!running;playB.textContent=running?"Pause":"Play"});
speedB.addEventListener("click",()=>{speed=speed===1?2:1;speedB.textContent=`Speed ${speed}×`});
kickoff(0);
// For checking: play whole matches without drawing.
window.simTeams=()=>teams;window.simData=DATA;
window.simFast=n=>{const start=(window.results||[]).length;let guard=0;while((window.results||[]).length<start+n&&guard++<5e6)update(1/30)};

const live=document.getElementById("live");let liveT=0;
// Possession as Opta and FotMob count it: each side's share of the passes.
function showLive(){const a=stats[0],b=stats[1],tot=a.passes+b.passes||1,p0=Math.round(a.passes/tot*100);
 const row=(k,l)=>`<span>${l}</span><b>${a[k]}</b><b>${b[k]}</b>`;
 live.innerHTML=`<span></span><b>${DATA.teams[0].short}</b><b>${DATA.teams[1].short}</b><span>Possession</span><b>${p0}%</b><b>${100-p0}%</b>`+
  `<span>xG</span><b>${a.xg.toFixed(2)}</b><b>${b.xg.toFixed(2)}</b>`+row("shots","Shots")+row("onTarget","On target")+row("passes","Passes")+row("dribbles","Take-ons")+row("tackles","Tackles won")+
  row("intercepts","Interceptions")+row("fouls","Fouls")+row("corners","Corners")+row("offsides","Offsides")}
function update(dt){
 if(phase==="play"){clock+=dt*18/60;
  if(ballState==="held"||ballState==="pass")stats[att].poss+=dt;
  if(clock>=90&&ballState!=="shot"){clock=90;flash.textContent="FULL TIME";flash.classList.add("on");say("Full time");
   (window.results=window.results||[]).push({score:[...score],stats:JSON.parse(JSON.stringify(stats))});
   dead(4,()=>{score=[0,0];hs.textContent=as.textContent="0";clock=0;stats[0]=blank();stats[1]=blank();kickoff(0)})}}
 else{wait-=dt;if(wait<=0){phase="play";flash.classList.remove("on");afterDead()}}
 clk.textContent=`${Math.min(90,Math.floor(clock))}'`;
 if(ballState==="pass"||ballState==="shot"||ballState==="loose"){
  if(fly.t<1){fly.t=Math.min(1,fly.t+dt/fly.dur);const k=ballState==="loose"?1-(1-fly.t)**2:fly.t;
   ball.position.lerpVectors(fly.from,fly.to,k);ball.position.y=fly.from.y*(1-k)+fly.to.y*k+fly.loft*4*k*(1-k)+.24;
   if(fly.t>=1&&ballState!=="loose")arrive()}
  if(ballState==="loose"){
   if(!outOfPlay()&&fly.t>.25&&ball.position.y<1.2){const[p,d]=nearest(all,ball.position,q=>q.stun>0);if(p&&d<1.1)give(p)}}}
 shape(dt);roles(dt);
 if(ballState==="held"&&carrier)carry(dt);
 move(dt);
 if((liveT-=dt)<=0){liveT=.5;showLive()}
 // The name over the man on the ball; once it's passed, over the man it's meant for.
 for(const p of all)p.tag.visible=namesOn&&p===named}

// Why each side plays the way it does: its numbers and each starter's strongest tendencies.
const TLABEL={shoot:"Shoots on sight",range:"Shoots from distance",dribble:"Takes men on",dribbleWin:"Beats his man",create:"Creates chances",longBall:"Long passer",
 lineBreak:"Breaks lines",passVolume:"Always on the ball",passSafe:"Safe passer",tackle:"Tackler",intercept:"Reads the game",
 press:"Presses high",recover:"Ball winner",foul:"Fouls a lot",sprint:"Sprinter",xg:"Finds scoring spots"};
const ILABEL=[["possession","Possession","%"],["passes","Accurate passes a match",""],["lineBreaks","Line-breaking passes a match",""],
 ["dribbles","Dribbles won a match",""],["shots","Shots a match",""],["chances","Chances created a match",""],
 ["highRegains","Ball wins in the final third",""],["tacklesInts","Tackles + interceptions a match",""],["xgAgainst","xG conceded a match",""]];
document.getElementById("data").innerHTML=DATA.teams.map((t,T)=>{const id=t.identity;
 const bars=ILABEL.map(([k,l,u])=>`<li><span>${l}</span><b>${(+id[k]).toFixed(k==="xgAgainst"?2:k==="possession"?1:1)}${u}</b><i style="--w:${Math.round(id.pct[k]*100)}%"></i></li>`).join("");
 const xi=t.xi.map(s=>{const top=s.tend?Object.entries(s.tend).filter(([k])=>!(s.missing||[]).includes(k)&&(s.slot!=="GK"||k==="passSafe"||k==="longBall")).sort((a,b)=>b[1]-a[1]).slice(0,2):[];
  return`<li><span class="n">${s.num??""}</span><span class="nm">${s.name}</span><span class="tg">${top.map(([k,v])=>`${TLABEL[k]} <small>${Math.round(v*100)}</small>`).join(" · ")||"Few league minutes: average"}</span></li>`}).join("");
 return`<div class="team"><h2><span class="kit" style="background:${t.colors.primary}"></span>${t.name}</h2>
 <p class="mgr">${t.manager} · ${t.formation}${t.managerStyle&&!t.managerStyle.known?" · manager style still being worked out from his record":""}</p>
 <h3>How they play (bar = rank among the 20 clubs, fuller = more)</h3><ul class="bars">${bars}</ul><h3>Starting XI and tendencies (vs players in his position)</h3><ul class="xi">${xi}</ul></div>`}).join("");
