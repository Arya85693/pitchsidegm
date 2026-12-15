// The two sides from the game's data: this season's league numbers for each club (ranked
// 0-1 against the other 19) and each starter's tendencies (ranked 0-1 against players in his position).
const DATA=/*DATA*/null;
const V=THREE.Vector3,DIR=[1,-1];
// Where each slot stands in its side's own frame: x up the pitch (own goal line at -52.5), z to its right.
const BASE={GK:[-50,0],RB:[-31,21],RCB:[-35,8],LCB:[-35,-8],LB:[-31,-21],DM:[-24,0],RCM:[-18,11],LCM:[-18,-11],
 RDM:[-23,7],LDM:[-23,-7],AM:[-12,0],RW:[-9,23],LW:[-9,-23],ST:[-5,0]};
// With the ball: how far each slot moves up and across. Full-backs push on, wingers hold the width,
// the centre-backs split.
const ATT={GK:[0,0],RB:[16,3],LB:[16,-3],RCB:[14,6],LCB:[14,-6],DM:[11,0],RCM:[14,-2],LCM:[14,2],RDM:[10,0],LDM:[10,0],AM:[14,0],RW:[14,2],LW:[14,-2],ST:[12,0]};

// A side's style, from its numbers: patience on the ball, dribbling, shooting, pressing, duels.
// The manager's own style, measured from his real games (public/data/managers.json), is blended in half and
// half: how much his sides keep the ball, how high they press and how direct they are. His tactics as the
// website sets them (tempo and press) set how quickly the ball moves and how fast legs tire.
const ENG=DATA.engine;
const TM=DATA.teams.map((t,i)=>{const q=t.identity.pct,m=t.managerStyle,b=(a,k)=>m&&m[k]!=null?(a+m[k])/2:a,keep0=(q.possession+q.passes)/2,tc=t.tactics||{};
 return{side:i,short:t.short,keep:b(keep0,"possession"),drib:q.dribbles,shots:q.shots,press:b(q.highRegains,"pressing"),duel:q.tacklesInts,long:b(q.longShare,"directness"),
  open:q.xgAgainst,vertical:b(q.lineBreaks,"directness"),invert:keep0>.85,
  tempo:tc.tempo==="fast"?1.15:tc.tempo==="slow"?.9:1,pressT:tc.pressing==="high"?1.2:tc.pressing==="low"?.9:1,pace:tc.tempo==="fast"?.85:tc.tempo==="slow"?1.12:1}});

// Calibration at team level: a side's patience (how much it values just keeping the ball, and how quickly
// it moves it on) fitted so its share of the passes, i.e. possession, comes out at its real level against
// this opponent.
const TCAL=DATA.teams.map(t=>t.patience??1);window.simTCal=TCAL;
// Cover: how much a side's defending takes off the chances it gives up, fitted so the xG it concedes
// here comes out at its real level against this opponent.
const TDEF=DATA.teams.map(t=>t.cover??1);window.simTDef=TDEF;
// Fouls: how readily a side's tacklers foul, fitted so its fouls a match come out at its real number.
const TFOUL=DATA.teams.map(t=>t.fouls??1);window.simTFoul=TFOUL;
const GKKITS=[[0xf28c28,0x111111],[0xf5d90a,0x111111]];
const hexNum=h=>parseInt(h.slice(1),16);
function mk(T){return DATA.teams[T].xi.map((s,i)=>mkPlayer(s,T,i))}
// One player, starter or substitute. His figure is made the first time he plays and kept for the next match;
// his calibration and his running numbers live on his data, so they carry across matches.
function mkPlayer(s,T,i){const t=DATA.teams[T],kit=[hexNum(t.kit.shirt),hexNum(t.kit.shorts)],ink=t.kit.number,gk=s.slot?s.slot==="GK":(s.positions||[])[0]==="GK";
  if(!s._mesh){s._mesh=player(gk?GKKITS[T][0]:kit[0],gk?GKKITS[T][1]:kit[1],i+T*5,s.num??"",gk?"#111":ink,s.short);s._mesh.rotation.order="YXZ";
   s._tag=label(s.short);s._mesh.add(s._tag)}
  const mesh=s._mesh,tag=s._tag;mesh.visible=true;mesh.rotation.set(0,0,0);
  const tend=s.tend||{};for(const k of["shoot","range","dribble","dribbleWin","create","longBall","lineBreak","passVolume","passSafe","tackle","intercept","press","recover","foul","sprint","xg"])if(tend[k]==null)tend[k]=.5;
  const[fx,fz]=s.slot?BASE[s.slot]:[0,0],raw=s.raw||{};
  // How often he takes a man on rather than passing, from his real per-90 numbers.
  const a=raw.dribble,P=raw.passVolume&&raw.passSafe?raw.passVolume/(raw.passSafe/100):null;
  const takeOn=a!=null&&P?a/(a+P):.02+.1*tend.dribble;
  // How readily he pulls the trigger, from his real shots per 90 (a midfielder who shoots 3 a game
  // shoots when he gets a sight of goal; a centre-back who shoots .5 doesn't).
  const trigger=Math.min(1.5,Math.max(.5,Math.sqrt((raw.shoot??1.2)/1.6)));
  // Calibration (demo/calibrate.ts): small per-player factors fitted so that, over many simulated
  // matches, his shots, take-ons, passes and tackles come out at his real numbers.
  const cal=s._cal||(s._cal=Object.assign({shoot:1,drib:1,pull:1,bite:1,acc:1},s.calib||{}));
  const st=s._st||(s._st={sh:0,dr:0,ps:0,pc:0,tk:0,ch:0,min:0});
  // His ratings in the game (0-100): pace, passing, dribbling, finishing, tackling, goalkeeping...
  // His ratings in play: scaled by how fresh he is, morale, home advantage, the score and any knock (mult),
  // as the website's engine does.
  const attrs=s.attrs||{};
  const p={team:T,idx:gk?0:i,slot:s.slot,name:s.short,id:s.id,data:s,attrs,tend,takeOn,trigger,cal,st,pos:new V(fx*DIR[T],0,fz*DIR[T]),tgt:new V(),mesh,tag,ph:Math.random()*6,
   face:0,sp:6.4,stun:0,down:0,downKind:"",cool:0,dive:0,diveTo:null,diveSide:0,slide:0,slideDir:new V(),
   cond:s.cond??100,risk:s.risk||{contact:1,muscle:1,layoff:1},mult:1,yellow:0,injured:null};
  p.at=k=>(attrs[k]??70)*p.mult;return p}
// A name tag, shown only on the man on the ball (and, once it's passed, the man it's meant for).
function label(name){const c=document.createElement("canvas");c.width=256;c.height=64;const x=c.getContext("2d");
 const t=new THREE.CanvasTexture(c);
 const draw=()=>{x.clearRect(0,0,256,64);x.font="600 32px 'Barlow Condensed',sans-serif";const w=Math.min(244,x.measureText(name).width+28);
  x.fillStyle="rgba(5,12,9,.75)";x.beginPath();x.roundRect((256-w)/2,8,w,48,12);x.fill();
  x.fillStyle="#fff";x.textAlign="center";x.textBaseline="middle";x.fillText(name,128,33,232);t.needsUpdate=true};
 draw();document.fonts.ready.then(draw);
 const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthWrite:false,depthTest:false,sizeAttenuation:false}));
 sp.scale.set(.12,.03,1);sp.center.set(.5,0);sp.position.y=2.1;sp.renderOrder=10;sp.visible=false;return sp}
const teams=[mk(0),mk(1)],all=[...teams[0],...teams[1]];
// Players walking off (substituted, sent off): still drawn, no longer in the game.
const extras=[];
const refreshAll=()=>{all.length=0;all.push(...teams[0],...teams[1])};
// The ball: 0.29 m across, a little over a real one's 0.22 so it reads from the wide cameras.
const BR=.145;
// A white ball with dark panels, so you can see it spin.
const ballTex=(()=>{const c=document.createElement("canvas");c.width=256;c.height=128;const x=c.getContext("2d");x.fillStyle="#f4f4f4";x.fillRect(0,0,256,128);
 x.fillStyle="#1d2330";for(const[px,py]of[[32,30],[96,64],[160,30],[224,64],[32,98],[160,98],[96,4],[224,124]]){x.beginPath();for(let k=0;k<5;k++){const a=k*1.2566-1.57;x.lineTo(px+13*Math.cos(a),py+13*Math.sin(a))}x.fill()}
 return new THREE.CanvasTexture(c)})();
const ball=new THREE.Mesh(new THREE.SphereGeometry(BR,24,16),new THREE.MeshStandardMaterial({map:ballTex,roughness:.45}));
ball.castShadow=true;scene.add(ball);

const SPEED={dribble:6.2,burst:7.8,run:8.4,press:7.6,jog:6.4,keeper:11};
// How a man gets going and pulls up (m/s²): about 6 off the mark, falling away as he nears full speed
// (by a quarter at 7 m/s); braking harder than that; and the rate he eases in at as he reaches his spot.
const MOVE={acc:6,fade:.036,brake:8,ease:3};
// Each side's back line, how far up the pitch in its own frame, held as one, and a count of possessions.
const LINE=[null,null],OVL=[{},{}],REF=[null,null];let possN=0;
const goalX=t=>52.5*DIR[t];
const flat=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const rnd=(a,b)=>a+Math.random()*(b-a);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const clampPitch=v=>{v.x=clamp(v.x,-50.5,50.5);v.z=clamp(v.z,-32.5,32.5);return v};
function nearest(list,pos,skip){let best=null,bd=1e9;for(const p of list){if(skip&&skip(p))continue;const d=flat(p.pos,pos);if(d<bd){bd=d;best=p}}return[best,bd]}
const outfield=q=>q.idx===0||q.stun>0; // skips keepers and anyone on the floor
const fx=(p,T)=>p.x*DIR[T]; // how far up the pitch, for side T
const best=(T,k,skip)=>teams[T].filter(p=>p.idx!==0&&!(skip&&skip(p))).sort((a,b)=>b.tend[k]-a.tend[k])[0];
const blank=()=>({xg:0,passes:0,shots:0,onTarget:0,goals:0,tackles:0,intercepts:0,fouls:0,corners:0,offsides:0,dribbles:0,throws:0,pens:0,passOk:0,big:0,poss:0,
 yellow:0,red:0,subs:0,injuries:0,headers:0,headGoals:0,headXg:0,saves:0,woodwork:0});
const stats=window.stats=[blank(),blank()];
// Big moments (a chance in the box, a shot worth something, a cross, a penalty) play out slower;
// only the watching slows, never the sim. slowHold: sim-seconds the slow-down lasts.
let slowHold=0;const bigMoment=t=>{slowHold=Math.max(slowHold,t)};window.simSlow=()=>slowHold>0;
let simTime=0,credit=0,hurtWait=[],stopT=0,throwing=false,groundKick=false,half=1,added=[null,null],goalsAtHT=0,boardT=0,kp=null,att=0,carrier=null,lastTouch=null,named=null,ballState="held",think=0,burst=0,phase="play",wait=0,afterDead=null,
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

// The pass in flight, until we know whether a team-mate got it.
let pend=null;
function passDone(ok){if(!pend)return;if(ok){stats[pend.T].passOk++;pend.c.st.pc++}pend=null}
function give(p,why){if(pend&&ballState==="pass")passDone(p.team===pend.T&&!fly.steal&&!fly.offside);throwing=false;groundKick=false;const changed=p.team!==att,prev=lastTouch;
 if(changed){possN++;for(const q of teams[1-p.team])q.cool=Math.max(q.cool,.7);if(TM[1-p.team].press>.5)counter=3}
 carrier=p;att=p.team;lastTouch=named=p;ballState="held";burst=0;
 think=(p.idx===0?rnd(.8,1.3):rnd(.25,.6)*(1.2-.5*TM[att].keep)*TCAL[att]**-.3)*TM[att].pace;dir.set(DIR[att],0,0);
 if(why)say(why);else if(changed&&p!==prev)say(`${p.name} wins it`)}
function launch(kind,to,recv,loft){passDone(false);
 fly.from.copy(ball.position).setY(ball.position.y-BR);fly.to.copy(to);fly.recv=recv;fly.kind=kind;fly.t=0;
 fly.steal=fly.cross=fly.offside=fly.header=fly.rebound=false;fly.ch=null;fly.shotKind=null;
 fly.goingOut=kind==="loose"&&Math.abs(to.z)>34&&Math.random()<.85;
 const d=flat(fly.from,to),sp=kind==="shot"?27:kind==="loose"?11:(d>26?23:19);
 fly.dur=Math.max(.3,d/sp);fly.loft=loft||0;ballState=kind;carrier=null}
const loose=to=>launch("loose",to.setY(0),null,rnd(0,1.2));
// Where a ball knocked away ends up: a few metres off, and from near the touchline often over it.
function knock(from,r1,r2){const a=rnd(0,Math.PI*2),d=rnd(r1,r2),to=from.clone().add(new V(Math.cos(a)*d,0,Math.sin(a)*d));
 if(Math.random()<clamp((Math.abs(from.z)-6)/20,0,.8))to.z=Math.sign(from.z)*rnd(34.5,37);return to}
function dead(t,fn){passDone(false);phase="dead";ballState="dead";carrier=null;wait=t;afterDead=fn;hurtWait=[];if(typeof runSubs==="function")runSubs()}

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
function freeAt(p,T,skip){let dm=99;for(const q of teams[1-T]){if(outfield(q)||q===skip)continue;dm=Math.min(dm,flat(q.pos,p))}
 return .4+.6*clamp((dm-1)/6,0,1)}
const goalDist=(p,T)=>Math.hypot(Math.max(.5,52.5-AX(p,T)),p.z);
function shotXg(c,T){const lane=inLane(c.pos,T),[,pd]=nearest(teams[1-T],c.pos,outfield);
 let x=xgAt(c.pos,T)*(lane.length===0?1.6:lane.length===1?.8:.55)*(pd<1.5?.7:1);
 // Following up a parry or a ball off the post: the keeper is still getting up.
 if(c.rebound>simTime)x*=1.6;
 // How well a side defends (fitted to the xG it really gives up) shapes the chances it allows in and
 // around the box; a shot from distance stays about what its distance makes it, however open the game.
 return Math.min(.75,x*(goalDist(c.pos,T)>18?Math.min(1.3,TDEF[1-T]):TDEF[1-T]))}
// Chance a carry of a few metres towards goal keeps the ball: men in front, close, take it off him.
function carryKeep(c,T,ahead){let risk=0;
 for(const q of teams[1-T]){if(q.stun>0)continue;const v=q.pos.clone().sub(c.pos).setY(0),d=v.length();if(d>14)continue;
  const cos=v.dot(ahead)/(d||1);if(cos<.45)continue;risk+=(q.idx===0?.3:.65*q.at("tackling")/75)*Math.exp(-d/5)}
 return clamp(1-risk*err(c.at("dribbling")),.1,.98)}
// Where to play a team-mate in: ahead of him along his run, so he meets it at full speed.
function passSpot(c,q){const d=flat(c.pos,q.pos),t=d/(d>26?23:19),run=q.tgt.clone().sub(q.pos).setY(0),rl=run.length();
 const to=q.pos.clone().setY(0);
 // Played into his run: as far along it as he will really get by the time the ball arrives, from the
 // speed he is already going that way and how quickly he can build on it.
 if(rl>1){run.normalize();const v0=q.vel?Math.max(0,q.vel.x*run.x+q.vel.z*run.z):0,a=MOVE.acc*.75,top=8.4*.9,
   tt=Math.max(0,Math.min(t,(top-v0)/a)),reach=v0*tt+.5*a*tt*tt+Math.max(v0,Math.min(top,v0+a*tt))*(t-tt);
  to.addScaledVector(run,Math.min(rl,reach))}else to.x+=DIR[q.team]*1;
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
 const e=err(c.at("passing")),A=c.cal.acc,d=Math.sqrt(L);
 // A long ball is a gamble that grows with distance: about half of 50 m kicks find a man, as in real games.
 const long=lofted?(.08+.34*clamp((d-26)/30,0,1))*(1.3-tn.longBall):0;
 // Misplacing a pass comes mostly from pressure: a man within a couple of steps makes it far likelier;
 // in space a good passer rarely gets one wrong. A long ground pass is a little harder to weight.
 const[,pd]=nearest(teams[1-T],c.pos,outfield),press=clamp((6-pd)/4.5,0,1),reach=lofted?0:.0025*Math.max(0,d-18);
 return{cut:clamp(cut*(1.1-.3*tn.passSafe)*(.5+.5*err(c.at("vision")))*A,0,.9),astray:clamp(((1-tn.passSafe)*(.03+.05*gain)+.07*press+reach+long)*e*A,0,.85),press,who}}
function options(){const c=carrier,T=att,tn=c.tend,m=mood(T),keeper=c.idx===0||throwing,opts=[];
 const toG=new V(goalX(T),0,0).sub(c.pos).setY(0).normalize();
 if(!keeper){
  // Shoot.
  // From outside the box, whether he hits it is his range (from how little xG his shots carry: Valverde
  // shoots from 25 yards, a poacher doesn't) and his long-shot rating.
  const x=shotXg(c,T),gd=goalDist(c.pos,T),far=gd>18?(.2+1.7*tn.range)*(.6+.8*c.at("longShots")/100)*clamp((34-gd)/12,0,1):1;
  // A shot is worth a bit more than its xG: saves and blocks win corners and rebounds.
  if(x>.004)opts.push({k:"shoot",v:(x*(.85+.6*tn.shoot)*c.trigger*c.cal.shoot+.007)*far-.006*m.keep*TCAL[T],x});
  // Carry it on, or take the man in front on.
  const keep=carryKeep(c,T,toG),next=clampPitch(c.pos.clone().addScaledVector(toG,4+8*keep));
  opts.push({k:"carry",v:(keep*threat(next,T)-(1-keep)*lossCost(c.pos,T))*(.85+.3*tn.dribble),keep});
  const[nd,pd]=nearest(teams[1-T],c.pos,outfield);
  if(nd&&pd<3.5&&!(c.toCool>0)&&(nd.pos.clone().sub(c.pos).setY(0).dot(toG))>0){const beat=clamp(.3+.45*tn.dribbleWin+.25*(c.at("dribbling")-nd.at("tackling"))/30,.1,.9),past=clampPitch(c.pos.clone().addScaledVector(toG,8));
   opts.push({k:"takeOn",v:(beat*threat(past,T)*freeAt(past,T,nd)-(1-beat)*lossCost(c.pos,T))*(.5+.6*tn.dribble)*(.7+3*c.takeOn)*c.cal.drib,nd})}
  // Cross from wide in the last third.
  // A cross also has value when it's cleared: corners and second balls.
  if(Math.abs(c.pos.z)>12&&AX(c.pos,T)>22){const box=teams[T].filter(q=>q!==c&&q.idx!==0&&AX(q.pos,T)>33&&Math.abs(q.pos.z)<14);
   if(box.length){const best=Math.max(...box.map(q=>xgAt(q.pos,T)));const win=clamp(.3+.07*box.length,0,.6)*(.8+.4*c.at("crossing")/100);
    opts.push({k:"cross",v:(win*1.2*best+.016-(1-win)*.006)*(.7+.6*tn.create)*(.6+.8*c.at("crossing")/100)})}}}
 // Every pass on.
 const maxD=throwing?24:keeper?55:34+14*tn.longBall;
 for(const q of teams[T]){if(q===c||q.stun>0)continue;const d=flat(c.pos,q.pos);if(d<(throwing?3:5)||d>maxD)continue;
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
function decide(){const c=carrier;
 // Under pressure deep in his own half, a defender just gets it away: high and long, often out for a throw.
 if(c.idx!==0&&!throwing&&AX(c.pos,att)<-28){const[,pd]=nearest(teams[1-att],c.pos,outfield);
  if(pd<3&&Math.random()<.5){lastTouch=named=c;c.kick=.35;say(`Cleared by ${c.name}`);
   const to=new V(c.pos.x+DIR[att]*rnd(28,48),0,Math.random()<.55?(Math.sign(c.pos.z)||1)*rnd(34.5,37):rnd(-28,28));
   return launch("loose",to,null,rnd(3,6))}}
 const all_=options();
 if(!all_.length){think=.3;return}
 // Taking a man on is a habit as much as a choice: with a defender in front of him, a player goes at
 // him at his own real rate (Doku far more than Rodri), calibrated to his take-ons per match.
 const tk=all_.find(o=>o.k==="takeOn");
 if(tk&&Math.random()<Math.min(.85,.1*c.cal.drib*(.3+6*c.takeOn))){if(window.onDecide)window.onDecide(c,tk,all_);return takeOn(tk.nd)}
 const opts=all_.filter(o=>o.k!=="takeOn");
 // Pick the best, with a little noise: the same player won't always see the same thing.
 let best=null,bv=-1e9;for(const o of opts){const v=o.v+Math.abs(o.v)*normalish(.18)+normalish(.003);if(v>bv){bv=v;best=o}}
 if(window.onDecide)window.onDecide(c,best,opts);
 if(best.k==="shoot")return shoot(flat(c.pos,new V(goalX(att),0,0)),null,best.x);
 if(best.k==="carry"){think=AX(c.pos,att)>25?rnd(.22,.4):rnd(.35,.65);burst=0;return}
 if(best.k==="takeOn")return takeOn(best.nd);
 if(best.k==="cross"){if(!cross())think=.3;return}
 playPass(best)}
const normalish=sd=>(Math.random()+Math.random()+Math.random()-1.5)*sd*2;
function takeOn(nd){const c=carrier;stats[att].dribbles++;c.st.dr++;c.toCool=1.5;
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
 // A misplaced pass still goes roughly where he meant it: overhit or underhit and a little to one side,
 // further off the longer the pass and the closer the man on him. It goes out only if it really crosses a line.
 if(roll<r.astray){recv=null;const d=flat(c.pos,to)||1,ux=(to.x-c.pos.x)/d,uz=(to.z-c.pos.z)/d,along=d*rnd(-.3,.35),side=(1.5+.12*d)*(1+(r.press||0))*normalish(1);
  to.x+=ux*along-uz*side;to.z+=uz*along+ux*side;
  // Aimed out wide, a misplaced ball often runs on towards the touchline.
  if(Math.abs(o.to.z)>17&&Math.random()<.7)to.z+=Math.sign(o.to.z)*rnd(4,11)}
 else if(roll<r.astray+r.cut*(1-r.astray)&&r.who){const w=r.who,ax=to.x-c.pos.x,az=to.z-c.pos.z,u=clamp(((w.pos.x-c.pos.x)*ax+(w.pos.z-c.pos.z)*az)/(ax*ax+az*az||1),.15,1);
  to.set(c.pos.x+ax*u,0,c.pos.z+az*u);recv=w;steal=true}
 // No offside from a throw-in; a throw loops from over his head and isn't counted as a pass.
 const off=!throwing&&!steal&&recv&&AX(q.pos,T)>offsideLine(T)+.8&&AX(q.pos,T)>AX(c.pos,T);
 if(c.idx===0&&!lofted)ball.position.y=BR;
 lastTouch=c;c.face=Math.atan2(to.x-c.pos.x,to.z-c.pos.z);const pd=flat(c.pos,to);launch("pass",to,recv,throwing?Math.max(1.2,pd*.09):lofted&&pd>34?pd*.13:0);fly.steal=steal;fly.offside=off&&Math.random()<.8;named=q;
 if(!throwing){pend={c,T};stats[T].passes++;c.st.ps++;kp=c;c.kick=.35}else c.throwT=.35;throwing=false;return true}
// For restarts and the keeper: the best pass by the same reckoning.
function pass(){const ps=options().filter(o=>o.k==="pass");if(!ps.length)return false;
 let best=ps[0];for(const o of ps)if(o.v+Math.abs(o.v)*normalish(.18)>best.v)best=o;return playPass(best)}
// A cross: to a runner in the box, lofted.
function cross(){const c=carrier,box=teams[att].filter(q=>q!==c&&q.idx!==0&&fx(q.pos,att)>30&&Math.abs(q.pos.z)<14);
 if(!box.length)return false;const hv=q=>xgAt(q.pos,att)*(q.at("aerial")/70)**2,tot=box.reduce((a,q)=>a+hv(q),0);let pick=Math.random()*tot,r=box[0];for(const q of box){pick-=hv(q);if(pick<=0){r=q;break}}
 const to=new V(goalX(att)-DIR[att]*rnd(6,11),0,rnd(-5,5));
 const miss=clamp(.55-.4*(c.at("crossing")-60)/40,.22,.6)*c.cal.acc;
 if(Math.random()<miss){r=null;to.set(goalX(att)-DIR[att]*rnd(1,17),0,rnd(-17,17))}
 lastTouch=c;launch("pass",to,r,rnd(3,4.5));fly.cross=true;named=r||c;pend={c,T:att};stats[att].passes++;c.st.ps++;kp=c;c.kick=.35;say(`${c.name} crosses`);return true}
function shoot(dg,kind,xg){if(ballState==="pass")passDone(true);const c=carrier||lastTouch,gx=goalX(att),d=DIR[att],k=teams[1-att][0];stats[att].shots++;if(kind==="header")stats[att].headers++;
 c.st.sh++;if(kp&&kp!==c&&kp.team===c.team)kp.st.ch++;kp=null;if(kind==="header")c.jump=.6;else c.kick=.35;
 if(xg==null)xg=kind==="pen"?.76:kind==="header"?Math.min(.5,.85*xgAt(c.pos,att)*TDEF[1-att]):kind==="fk"?.07:shotXg(c,att);stats[att].xg+=xg;if(kind==="header")stats[att].headXg+=xg;
 // A defender in the way can block it: off him and behind for a corner, or loose in the box. From
 // distance there's more of the lane to fill: about a third of real shots from outside the box are blocked.
 const lane=inLane(c.pos,att).filter(q=>flat(q.pos,c.pos)<12).sort((a,b)=>flat(a.pos,c.pos)-flat(b.pos,c.pos)),bl=lane[0],bd=bl?flat(bl.pos,c.pos):99;
 if(kind!=="fk"&&kind!=="header"&&kind!=="pen"&&bl&&Math.random()<(bd<4?.4:goalDist(c.pos,att)>18?.3:0)){lastTouch=named=bl;say(`${c.name}'s shot is blocked by ${bl.name}`);
  const s=Math.sign(c.pos.z)||1,defl=Math.random()<.55?new V(gx+d*2,0,s*rnd(5,16)):bl.pos.clone().add(new V(d*rnd(2,6),0,rnd(-6,6)));
  launch("shot",bl.pos.clone().setY(.7),null,0);fly.outcome="block";fly.defl=defl;bl.stun=Math.max(bl.stun,.3);return}
 // Scored at the rate of its xG, a good finisher a little more; of the rest, the better the chance
 // the likelier it's on target.
 const fin=goalDist(c.pos,att)>18?c.at("longShots"):c.at("finishing"),
  pg=kind==="pen"?clamp(.76*(1+(c.at("finishing")-75)/250)*(1-(k.at("goalkeeping")-78)/200),.6,.9):clamp(xg*(1+(fin-75)/90)*(1-(k.at("goalkeeping")-78)/100),.005,.9),r=Math.random(),s=Math.random()<.5?-1:1;
 let out=r<pg?"goal":r<pg+(1-pg)*(.32+.4*xg)?"save":"miss";
 // Of the misses, some hit the woodwork and come back into play: half the website's share per miss, as the
 // demo misses more often; about one every two matches, as in real games.
 if(out==="miss"&&Math.random()<ENG.woodwork*.5)out="post";
 let to;
 if(out==="goal")to=new V(gx+d*.9,rnd(.2,1.9),s*rnd(1.3,3.2));
 else if(out==="save")to=new V(gx-d*.9,rnd(.2,1.6),s*rnd(.4,2.8));
 else if(out==="post")to=new V(gx,rnd(.4,2.2),s*3.66);
 else to=Math.random()<.6?new V(gx+d*4,rnd(.1,1.4),s*rnd(4.4,8)):new V(gx+d*4,rnd(2.9,4.2),rnd(-3,3));
 if(out==="goal"||out==="save")stats[att].onTarget++;
 lastTouch=named=c;launch("shot",to,null,0);fly.outcome=out;fly.shotKind=kind;const big=xg>=.3||kind==="pen";if(big)stats[att].big++;if(big||out==="goal")bigMoment(fly.dur+1.3);
 // The keeper goes for it: gets there on a save, a fraction short on a goal, nowhere near a miss.
 const kz=out==="save"?to.z:out==="goal"?to.z*.45:clamp(to.z*.4,-3,3),dz=kz-k.pos.z;
 k.diveTo=new V(gx-d*1.1,0,kz);k.diveY=out==="miss"||out==="post"?.2:to.y;k.dive=fly.dur+.7;k.diveWait=Math.max(0,fly.dur-.4);k.diveSide=Math.abs(dz)>1.2?Math.sign(dz)*-d:0;
 // He sets himself on the line of the shot first, then goes.
 k.setTo=new V(gx-d*1.1,0,k.pos.z+(kz-k.pos.z)*.25);
 const xs=` (${xg.toFixed(2)} xG)`;say((kind==="pen"?`${c.name} takes the penalty`:kind==="header"?`${c.name} heads at goal`:kind==="fk"?`${c.name} goes for goal from the free kick`:`${c.name} shoots`)+xs)}
// A foul gives a free kick; close enough and central, a shot at goal. In his own box a defender is far
// more careful: about one penalty in seven matches a side, as in real games.
const inBoxAt=c=>AX(c.pos,c.team)>36&&Math.abs(c.pos.z)<20.16;
function foul(c,pr,slide){stats[pr.team].fouls++;pr.st.fl=(pr.st.fl||0)+1;if(slide){pr.slide=.3;pr.down=.6;pr.downKind="slide"}c.stun=.9;c.down=.8;c.downKind="fall";
 const spot=c.pos.clone(),T=c.team,inBox=inBoxAt(c);knockChance(c);booking(pr,inBox);if(inBox)return awardPen(T,pr);say(`Foul by ${pr.name}`);dead(1.6,()=>freeKick(T,spot));setPiece={kind:"fk",team:T,spot}}
function tackle(c,pr){pr.cool=2;pr.slideDir.copy(c.pos).sub(pr.pos).setY(0).normalize();
 if(Math.random()<Math.min(.9,(.12+.3*pr.tend.foul)*(inBoxAt(c)?.04:1)*TFOUL[pr.team]))return foul(c,pr,true);
 const win=clamp(.35+.35*pr.tend.tackle-.3*c.tend.dribbleWin*(burst>0?1:.5)+.25*(pr.at("tackling")-c.at("dribbling"))/30,.05,.9);
 if(Math.random()<win){stats[pr.team].tackles++;pr.st.tk++;c.stun=.9;c.down=.6;c.downKind="fall";knockChance(c);
  if(Math.random()<.45){pr.slide=.35;pr.down=.7;pr.downKind="slide";say(`Tackle by ${pr.name}`);lastTouch=named=pr;loose(knock(c.pos,3,8))}
  else if(Math.abs(c.pos.z)>18&&Math.random()<.4){pr.slide=.2;say(`${pr.name} pokes it away`);lastTouch=named=pr;
   loose(new V(c.pos.x+rnd(-4,4),0,Math.sign(c.pos.z)*rnd(34.5,36)))}
  else{pr.slide=.15;give(pr,`Tackle by ${pr.name}`)}}
 else{pr.slide=.35;pr.stun=1.2;pr.down=1.1;pr.downKind="slide";say(`${c.name} skips past ${pr.name}`);burst=.7;think=Math.max(think,.5)}}

// ---- Cards, injuries and substitutions, as the website's engine has them (demo/engine-numbers.ts) ----
// A foul may be a booking: each side at its real cards per foul (the engine's 1.4 times in the box, a
// fifth as likely once he's on a yellow); a second yellow, or rarely a straight red, sends him off.
const evEl=document.getElementById("events"),events=[];
function log(T,kind,text){events.push({m:clk.textContent,T,kind,text});if(!fast)drawEvents()}
function drawEvents(){if(evEl)evEl.innerHTML=events.map(e=>`<li class="e-${e.kind}"><span>${e.m}</span><i aria-hidden="true"></i><b>${DATA.teams[e.T].short}</b> ${e.text}</li>`).join("")}
function cardFlash(t,col){flash.textContent=t;flash.style.color=col;flash.classList.add("on");boardT=1.6}
function booking(p,inBox){const I=DATA.teams[p.team].identity,y=clamp(I.fouls?I.yellows/I.fouls:ENG.card.yellow,.08,.35);
 if(Math.random()<ENG.card.red)return sendOff(p,"Straight red");
 if(Math.random()<y*(inBox?1.4:1)*(p.yellow?.2:1)){p.yellow++;stats[p.team].yellow++;
  if(p.yellow>=2)return sendOff(p,"Second yellow");
  cardFlash("YELLOW CARD","#ffd21f");log(p.team,"yellow",p.name)}}
function sendOff(p,why){stats[p.team].red++;cardFlash("RED CARD","#ff3b30");log(p.team,"red",`${p.name}${why==="Second yellow"?" (second yellow)":""}`);
 leave(p,new V(clamp(p.pos.x,-20,20),0,-36));setTimeout(()=>say(`${why}: ${p.name} is sent off`),0)}
// Off the pitch: out of the side, walking to the touchline, then gone.
function leave(p,to){const tm=teams[p.team],i=tm.indexOf(p);if(i>=0)tm.splice(i,1);refreshAll();
 p.leaving=true;p.stun=0;p.down=0;p.tgt.copy(to);p.sp=p.injured?2.2:3.6;p.tag.visible=false;extras.push(p);
 pressers=pressers.filter(q=>q!==p);fly.ch=null;if(fly.recv===p)fly.recv=null;if(named===p)named=null;showers=showers.filter(w=>w.q!==p);
 if(setPiece){if(setPiece.taker===p)setPiece.taker=null;if(setPiece.spots instanceof Map)setPiece.spots.delete(p)}
 hurtWait=hurtWait.filter(q=>q!==p)}
// Injuries: a contact injury in a tackle or foul, a muscle giving way (more as he tires). Type and length
// from the website's catalogue of real injuries; a minor knock he often plays through.
const CAT=ENG.catalogue,CW={contact:CAT.map(k=>k.share*k.contact),muscle:CAT.map(k=>k.share*(1-k.contact))};
const wpick=w=>{let r=Math.random()*w.reduce((a,b)=>a+b,0);for(let i=0;i<w.length;i++){r-=w[i];if(r<=0)return i}return w.length-1};
const gauss=()=>Math.sqrt(-2*Math.log(1-Math.random()))*Math.cos(2*Math.PI*Math.random());
function rollInjury(cause,risk){const kind=CAT[wpick(CW[cause])],v=kind.variants.length===1?kind.variants[0]:kind.variants[wpick(kind.variants.map(x=>x.weight))];
 let days=Math.random()<v.minor?clamp(Math.round(Math.exp(Math.log(3.5)+.5*gauss())),1,7):clamp(Math.round(Math.exp(Math.log(v.median)+v.spread*gauss())),8,450);
 days=Math.max(1,Math.round(days*(risk.layoff||1)));
 const name=v.grades?(days<=7?v.grades[0]:days>=(v.severeFrom??42)?v.grades[2]:v.grades[1]):v.names?v.names[Math.floor(Math.random()*v.names.length)]:v.name;
 return{name,days}}
const outFor=d=>d<=7?"a few days":d<=12?"about a week and a half":d<=45?`about ${Math.round(d/7)} weeks`:d<=300?`about ${Math.round(d/30)} months`:"most of a year";
function knockChance(c){if(Math.random()<ENG.injury.contactPerDuel*(c.risk.contact||1))hurt(c,"contact")}
function hurt(p,cause){if(p.injured||p.leaving)return;const inj=rollInjury(cause,p.risk);
 if(inj.days<=10&&Math.random()<(inj.days<=7?ENG.injury.playThrough:ENG.injury.playThroughShort)){if(cause==="contact")say(`${p.name} takes a knock but carries on`);return}
 p.injured=inj;stats[p.team].injuries++;p.stun=1e6;p.down=1e6;p.downKind="fall";
 if(carrier===p){lastTouch=p;loose(knock(p.pos,1,3))}
 log(p.team,"inj",`${p.name}: ${inj.name.toLowerCase()}, out ${outFor(inj.days)}`);say(`${p.name} is down injured`);hurtWait.push(p);stopT=0}
// The referee stops play for a man down: the side that had the ball gets it back where it was.
function stopPlay(){const T=carrier?carrier.team:att,spot=clampPitch(ball.position.clone().setY(0));spot.z=clamp(spot.z,-33,33);
 say("Play is stopped for the injury");credit+=1;setPiece={kind:"drop",team:T,spot};dead(4,()=>{const tk=setPiece?.taker||nearest(teams[T],spot,q=>q.idx===0||q.stun>0)[0];setPiece=null;restartTo(tk,spot,"Play restarts",.8)})}
// Substitutions as the website makes them: in the second half, at 58, 68, 76 and 84 minutes, up to two of
// the most tired at a time (below 74 condition, 82 from the 76th), five in all in three stoppages, each for
// the best man on the bench in that position; an injured man off at once if there are changes left.
const subState=[0,1].map(()=>({used:0,windows:0,lastMin:-1,cp:0,queue:[],gone:new Set()}));
const SLOTPOS={GK:"GK",RB:"RB",LB:"LB",RCB:"CB",LCB:"CB",DM:"DM",RDM:"DM",LDM:"DM",RCM:"CM",LCM:"CM",AM:"AM",RW:"RW",LW:"LW",ST:"ST"};
function bestBench(T,slot){const S=subState[T],role=SLOTPOS[slot];let best=null,br=-1;
 for(const s of DATA.teams[T].bench){if(S.gone.has(s)||S.queue.some(q=>q.inn===s))continue;if((role==="GK")!==((s.positions||[])[0]==="GK"))continue;
  const r=(s.ratings?.[role]??s.rating)*(.85+.15*(s.cond??100)/100);if(r>br){br=r;best=s}}return best}
function subCheck(T){const S=subState[T];if(half!==2||S.used+S.queue.length>=ENG.maxSubs)return;let cp=0;for(const c of ENG.subCheckpoints)if(clock>=c)cp=c;
 if(!cp||S.cp>=cp)return;S.cp=cp;if(S.windows>=ENG.maxStoppages)return;const th=cp>=76?ENG.subThreshold[1]:ENG.subThreshold[0];
 let budget=Math.min(2,ENG.maxSubs-S.used-S.queue.length);
 for(const out of teams[T].filter(p=>p.idx!==0&&p.cond<th&&!S.queue.some(q=>q.out===p)).sort((a,b)=>a.cond-b.cond)){if(budget<=0)break;const inn=bestBench(T,out.slot);if(inn){S.queue.push({out,inn});budget--}}}
function runSubs(){for(const T of[0,1]){const S=subState[T];
  for(const p of teams[T])if(p.injured&&p.stun>1e5&&!S.queue.some(q=>q.out===p)){const inn=S.used+S.queue.length<ENG.maxSubs?bestBench(T,p.slot):null;
   if(inn)S.queue.unshift({out:p,inn});else{p.stun=0;p.down=0;hurtWait=hurtWait.filter(q=>q!==p)}}
  if(!S.queue.length)continue;const m=Math.floor(clock);if(m!==S.lastMin){S.windows++;S.lastMin=m}
  for(const{out,inn}of S.queue.splice(0))if(teams[T].includes(out))substitute(T,out,inn);
  wait=Math.max(wait,2.4)}}
function substitute(T,out,inn){const S=subState[T];S.used++;S.gone.add(inn);stats[T].subs++;credit+=.5;
 const i=teams[T].indexOf(out),p=mkPlayer(inn,T,10+S.used);p.slot=out.slot;p.idx=out.idx;p.pos.set(clamp(out.pos.x,-8,8),0,-34.6);p.face=0;
 teams[T][i]=p;refreshAll();if(carrier===out)carrier=null;leave(out,new V(out.pos.x,0,-36));
 log(T,"sub",`${inn.short} on for ${out.name}${out.injured?" (injured)":""}`);say(`Substitution, ${DATA.teams[T].short}: ${inn.short} on for ${out.name}`)}
// Fitness and form each moment: condition falls with every minute (less for a high-stamina man, more for
// a side that presses and plays fast), muscles give way more as he tires, and his ratings follow.
function upkeep(dt){const gm=dt*.1;
 for(const p of all){const tm=TM[p.team],sF=p.idx===0?.25:1.35-(p.attrs.stamina??65)/100;
  p.cond=Math.max(0,p.cond-gm*ENG.fatiguePerMin*sF*tm.tempo*tm.pressT/.7);p.st.min+=gm;
  if(!p.injured&&Math.random()<ENG.injury.musclePerMinute*(p.risk.muscle||1)*(1+ENG.injury.fatiguePer10*Math.max(0,75-p.cond)/10)*(p.idx===0?.2:1)*gm)hurt(p,"muscle")}
 for(const T of[0,1]){const home=T===0?1+ENG.homeAdvantage:1,sc=1-Math.sign(score[T]-score[1-T])*ENG.gameState,mo=1+ENG.moraleWeight*(DATA.teams[T].morale/100-.5);
  for(const p of teams[T])p.mult=(.8+.2*p.cond/100)*mo*home*sc*(p.injured?.85:1);subCheck(T)}}

// Restarts. Each puts the ball down, picks the taker and lines everyone up (see roles()).
function restartTo(p,spot,why,t){ball.position.set(spot.x,BR,spot.z);p.pos.set(spot.x-DIR[p.team]*.6,0,spot.z);att=p.team;give(p,why);think=t}
// A foul in the box: a penalty. The side's best finisher takes it from the spot, one on one with the
// keeper on his line; everyone else waits outside the box and the arc, behind the ball.
const penTaker=T=>teams[T].filter(p=>p.idx!==0&&p.stun<=0).sort((a,b)=>(b.at("finishing")+10*b.tend.shoot)-(a.at("finishing")+10*a.tend.shoot))[0];
function awardPen(T,pr){const spot=new V(goalX(T)-DIR[T]*11,0,0);say(`Penalty! Foul by ${pr.name}`);stats[T].pens++;
 flash.style.color="";flash.textContent="PENALTY";flash.classList.add("on");boardT=2;setPiece={kind:"pen",team:T,spot};dead(3,()=>penalty(T,spot))}
function penalty(T,spot){const tk=setPiece?.taker||penTaker(T);setPiece=null;restartTo(tk,spot,"Penalty",.1);tk.pos.set(spot.x-DIR[T]*1.2,0,spot.z);shoot(11,"pen")}
function freeKick(T,spot){const pre=setPiece?.taker;setPiece=null;const dg=flat(spot,new V(goalX(T),0,0));
 if(dg<28&&Math.abs(spot.z)<20){const tk=pre||best(T,"shoot");restartTo(tk,spot,"Free kick",.1);shoot(dg,"fk")}
 else{const tk=pre||nearest(teams[T],spot,q=>q.idx===0)[0];restartTo(tk,spot,"Free kick",.9)}}
// The full-back on that side takes the throw; high up the pitch, often the winger; if neither is near,
// whoever is closest.
function thrower(T,spot){const side=q=>Math.sign(BASE[q.slot][1]*DIR[T])===Math.sign(spot.z);
 const fb=teams[T].find(q=>/^(R|L)(B|WB)$/.test(q.slot)&&side(q)),w=teams[T].find(q=>/^(R|L)(W|M)$/.test(q.slot)&&side(q));
 const pick=AX(spot,T)>25&&w&&Math.random()<.45?w:fb;
 return pick&&pick.stun<=0&&flat(pick.pos,spot)<32?pick:nearest(teams[T],spot,q=>q.idx===0)[0]}
// Two team-mates come short to offer for it: one down the line, one infield.
let showers=[];
function throwIn(T,spot){const tk=setPiece?.taker||nearest(teams[T],spot,q=>q.idx===0)[0];setPiece=null;restartTo(tk,spot,"Throw-in",.8);throwing=true;
 const s=-Math.sign(spot.z);
 showers=teams[T].filter(q=>q!==tk&&q.idx!==0).sort((a,b)=>flat(a.pos,spot)-flat(b.pos,spot)).slice(0,2)
  .map((q,i)=>({q,at:clampPitch(new V(spot.x+DIR[T]*(i?-rnd(4,7):rnd(6,10)),0,spot.z+s*(i?rnd(9,13):rnd(3,6))))}))}
function corner(T,side){const spot=new V(goalX(T)-DIR[T]*.5,0,side*33.5),tk=setPiece?.taker||best(T,"create");setPiece=null;stats[T].corners++;
 restartTo(tk,spot,"Corner",.2);if(!cross())think=.4}
// A goal kick: the ball on the ground at the edge of the six-yard box, on the side it went out; the
// keeper walks up behind it and plays it off the ground, short or long.
const gkPiece=(T,z)=>({kind:"gk",team:T,spot:new V(-DIR[T]*(52.5-5.5),0,(Math.sign(z)||1)*rnd(4,8))});
function goalKick(T){const sp=setPiece,k=teams[T][0],spot=sp?.spot||gkPiece(T,k.pos.z).spot;setPiece=null;
 restartTo(k,spot,"Goal kick",rnd(.6,1.1));k.pos.set(spot.x-DIR[T]*1.4,0,spot.z);groundKick=true}
function kickoff(T){setPiece=null;LINE[0]=LINE[1]=REF[0]=REF[1]=null;for(const tm of teams)for(const p of tm){const[bx,bz]=BASE[p.slot];p.pos.set(bx*DIR[p.team],0,bz*DIR[p.team]);p.stun=p.down=p.dive=p.slide=0;p.vel?.set(0,0,0);p.tp=null}
 for(const p of teams[1-T]){const r=Math.hypot(p.pos.x,p.pos.z);if(r<9.5)p.pos.multiplyScalar(9.5/Math.max(r,.1))}
 const s=teams[T].find(p=>p.slot==="ST")||teams[T].filter(p=>p.idx!==0).sort((a,b)=>BASE[b.slot][0]-BASE[a.slot][0])[0];s.pos.set(-DIR[T]*.6,0,0);ball.position.set(0,BR,0);att=T;give(s,"Kick-off");think=.7}
// The ball out of play: a throw-in, a corner or a goal kick, against the side that touched it last.
function outOfPlay(){const b=ball.position,last=lastTouch?lastTouch.team:att;
 if(Math.abs(b.z)>34){const T=1-last,spot=new V(clamp(b.x,-50,50),0,Math.sign(b.z)*33.8);say("Throw-in");stats[T].throws++;setPiece={kind:"throw",team:T,spot};dead(1.3,()=>throwIn(T,spot));return true}
 if(Math.abs(b.x)>52.5){const end=Math.sign(b.x),T=end===DIR[0]?0:1; // T attacks this end
  if(last!==T){say("Corner");const side=Math.sign(b.z)||1;setPiece={kind:"corner",team:T,side};dead(1.8,()=>corner(T,side))}
  else{say("Goal kick");setPiece=gkPiece(1-T,b.z);dead(1.5,()=>goalKick(1-T))}return true}
 return false}

function arrive(){
 if(ballState==="pass"){const r=fly.recv;
  if(fly.offside&&r){stats[r.team].offsides++;say(`Offside: ${r.name}`);const T=1-r.team,spot=fly.to.clone();setPiece={kind:"fk",team:T,spot};dead(1.4,()=>freeKick(T,spot));return}
  if(r&&r.stun<=0&&flat(r.pos,fly.to)<2.6){
   const[q,qd]=nearest(teams[1-r.team],fly.to,outfield);
   if(fly.cross){// In the air: the defender may clear it; otherwise a header at goal.
    // The header is won in the air: his aerial rating against the attacker's. Cleared, it often goes
    // behind for a corner, or drops around the edge of the box for a second ball.
    const clr=clamp(.48+.15*q?.tend.intercept+((q?.at("aerial")??70)-r.at("aerial"))/80,.2,.8);
    if(q&&qd<2.4&&Math.random()<clr){lastTouch=named=q;q.jump=.5;say(`Cleared by ${q.name}`);const gx=goalX(r.team),dd=DIR[r.team];
     const rr=Math.random(),sz=Math.sign(fly.to.z)||1;
     loose(rr<.35?new V(gx+dd*2,0,sz*rnd(4,14)):rr<.55?new V(gx-dd*rnd(6,20),0,sz*rnd(34.5,37)):new V(gx-dd*rnd(15,26),0,rnd(-13,13)));return}
    // Won it: a header at goal, or cushioned down to keep it, at his own rate (calibrated like his shots).
    if(Math.random()<Math.min(1,.75*r.cal.shoot)){carrier=null;lastTouch=named=r;att=r.team;return shoot(flat(r.pos,new V(goalX(att),0,0)),"header")}
    give(r,`${r.name} brings it down`);return}
   if(!fly.steal&&q&&qd<1.4&&qd<flat(r.pos,fly.to)+.5&&Math.random()<.45){stats[q.team].intercepts++;give(q,`${q.name} gets there first`);return}
   if(fly.steal){stats[r.team].intercepts++;
    if(Math.random()<(fly.loft>1.5?.65:.4)){lastTouch=named=r;if(fly.loft>1.5)r.jump=.5;say(fly.loft>1.5?`Headed away by ${r.name}`:`Deflected by ${r.name}`);loose(knock(fly.to,5,14))}else give(r,`Intercepted by ${r.name}`)}else give(r)}
  else{const v=fly.to.clone().sub(fly.from).setY(0).normalize();loose(fly.to.clone().addScaledVector(v,4))}
  return}
 const sh=lastTouch,k=teams[1-att][0],d=DIR[att];
 if(fly.outcome==="block"){loose(fly.defl);return}
 if(fly.outcome==="post"){stats[att].woodwork++;say(`${sh.name} hits the post!`);lastTouch=named=sh;const s=Math.sign(fly.to.z)||1;
  loose(new V(goalX(att)-d*rnd(3,12),0,s*rnd(-2,10)));fly.rebound=true;return}
 if(fly.outcome==="goal"){if(!fast&&window.onGoal)window.onGoal(fly.to.x);stats[att].goals++;score[att]++;hs.textContent=score[0];as.textContent=score[1];
  if(fly.shotKind==="header")stats[att].headGoals++;log(att,"goal",`${sh.name}${fly.shotKind==="header"?" (header)":fly.shotKind==="pen"?" (pen)":fly.shotKind==="fk"?" (free kick)":""}`);
  flash.style.color="";flash.textContent="GOAL";flash.classList.add("on");say(`GOAL! ${sh.name}`);const t=1-att;dead(2.8,()=>kickoff(t))}
 else if(fly.outcome==="save"){
  // As on the website: about three saves in ten are tipped behind for a corner, some are parried back
  // into the box for whoever gets there first (the keeper still on the floor), the rest held.
  stats[1-att].saves++;const r=Math.random(),s=Math.sign(fly.to.z)||1;
  if(r<ENG.parryCorner){say(`${k.name} tips it round the post`);lastTouch=named=k;loose(new V(goalX(att)+d*2,0,s*rnd(5,12)))}
  else if(r<ENG.parryCorner+2*ENG.rebound){say(`${k.name} parries it`);lastTouch=named=k;k.stun=Math.max(k.stun,1);k.down=Math.max(k.down,1);k.downKind="fall";
   loose(new V(goalX(att)-d*rnd(4,10),0,s*rnd(1,9)));fly.rebound=true}
  else give(k,`Saved by ${k.name}`)}
 else{say(fly.to.y>2.5?`${sh.name} fires over`:`${sh.name} shoots wide`);const t=1-att;setPiece=gkPiece(t,fly.to.z);dead(1.8,()=>goalKick(t))}}

// Everyone's place in the shape. With the ball: full-backs on, wingers wide, centre-backs split (a side
// that keeps the ball tucks its right-back into midfield). Without: back into a block that shifts to
// the ball, higher for a pressing side, looser for one that leaves gaps.
function shape(dt){const b=ball.position;
 teams.forEach((tm,T)=>{const d=DIR[T],s=TM[T],m=mood(T),attacking=setPiece?T===setPiece.team:T===att,
  lag=attacking?null:tm.reduce((a,p)=>p.idx!==0&&(!a||p.pos.x*d>a.pos.x*d)?p:a,null),bfx=b.x*d,bfz=b.z*d;
  // The shape follows the ball a moment behind it, as players read a pass, rather than snapping to it
  // with every touch. (bfx, bfz: where the ball is; rfx, rfz: where the side has caught up to.)
  const ref=REF[T]||(REF[T]=b.clone().setY(0));ref.x+=(b.x-ref.x)*Math.min(1,dt*1.1);ref.z+=(b.z-ref.z)*Math.min(1,dt*1.1);
  const rfx=ref.x*d,rfz=ref.z*d;
  let shift=clamp(rfx*.5,-14,22)+(attacking?6+m.push:-5+9*m.press+m.push*.4);
  // Without the ball the back four is one line, and it moves as one: it steps up together when the ball
  // goes back or the man on it is closed down, drops off a few yards when he has time to look up and
  // play it in behind, and always stays goal-side of the ball. The midfield sits a set distance in front
  // and the forwards a set distance in front of that, so the side keeps its shape as one block.
  const backs=tm.filter(p=>/CB|B$/.test(p.slot));
  if(attacking||!backs.length)LINE[T]=backs.length?backs.reduce((a,p)=>a+p.pos.x*d,0)/backs.length:null;
  else{const opp=carrier&&carrier.team!==T?carrier:null,pr=pressers[0],tight=opp&&pr&&flat(pr.pos,opp.pos)<3.5,
    goneBack=ballState==="pass"&&fly.recv&&fly.recv.team!==T&&fly.to.x*d>b.x*d+4;
   const want=clamp(Math.min(-35+shift+(goneBack?5:tight?2:opp&&bfx>-30?-4:0),bfx-5),-47,6),cur=LINE[T]??want,
    rate=(want<cur-6?7:3.5)*dt;LINE[T]=cur+clamp(want-cur,-rate,rate)}
  // An overlap: with the ball out wide in the other half, his full-back (about half the time) bends
  // round the outside of the winger towards the byline, and the winger comes inside off the touchline.
  let ovl=0;if(attacking&&!setPiece&&bfx>-8&&Math.abs(bfz)>12){const sd=Math.sign(bfz);
   if(OVL[T].n!==possN||OVL[T].s!==sd)OVL[T]={n:possN,s:sd,go:Math.random()<.5};if(OVL[T].go)ovl=sd}
  for(const p of tm){p.sp=SPEED.jog;
   if(p.idx===0){p.tgt.set(-50.5*d,0,clamp(b.z*.15,-3,3));
    // Through on goal: the keeper comes out along the line to the ball to narrow the angle.
    const own=new V(-52.5*d,0,0),dist=flat(b,own);
    if(!attacking&&carrier&&carrier.team!==T&&dist<24&&inLane(carrier.pos,carrier.team).length===0){
     p.tgt.copy(own).addScaledVector(b.clone().sub(own).setY(0).normalize(),Math.min(.3*dist,6));p.sp=6.5}
    continue}
   let[x,z]=BASE[p.slot];
   if(attacking){let[ox,oz]=ATT[p.slot];if(s.invert&&p.slot==="RB"){ox=9;oz=-13}x+=ox;z+=oz;z+=(rfz-z)*.1}
   else z+=(rfz-z)*.32*(1-.45*s.open);
   if(!attacking&&LINE[T]!=null)x=clamp(/CB|B$/.test(p.slot)?LINE[T]+(/CB/.test(p.slot)?0:1):LINE[T]+(x+35)*.55,-49,47);
   // A defender or holding man caught well upfield when the ball is lost hurries back into the line;
   // the forwards jog back in their own time.
   if(!attacking&&LINE[T]!=null&&/CB|B$|DM/.test(p.slot)&&p.pos.x*d>x+10)p.sp=SPEED.run-1.4;
   else x=clamp(x+shift,-49,47);
   // Beaten: the ball is nearer his goal than he is. He sprints back to get goal-side of it.
   // One man (the furthest up) may stay up the pitch; while the ball is out, everyone else gets back too.
   // Who gets back depends on his job: the back line and the holding men sprint goal-side of the ball,
   // the eights get level with it, the forwards and wingers stay up for the counter. That is where the
   // gaps in a real defence come from.
   if(!attacking&&p!==lag&&p.pos.x*d>bfx-1){
    if(/CB|B$|DM/.test(p.slot)){x=Math.max(-49,Math.min(x,bfx-4));z+=(bfz-z)*.3;p.sp=SPEED.run}
    else if(/CM|^.M$/.test(p.slot)){x=Math.max(-49,Math.min(x,bfx+1));p.sp=SPEED.run-1}
    else{x=Math.min(x,Math.max(bfx+6,x-6));p.sp=SPEED.jog}}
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
   if(ovl&&Math.sign(BASE[p.slot][1])===ovl&&p!==carrier){
    if(/^[LR]W?B$/.test(p.slot)){x=Math.min(Math.max(x,bfx+9),offsideLine(T)-.8,44);z=ovl*31;p.sp=SPEED.run}
    else if(/^[LR]W$/.test(p.slot))z=ovl*Math.min(Math.abs(z),15)}
   p.tgt.set(x*d,0,z*d)}
  // Near his own box a back four marks: the most dangerous runners each get the nearest defender,
  // goal-side and touch-tight, the rest hold the zone.
  if(!attacking&&bfx<-10){const used=new Set();
   const runners=teams[1-T].filter(q=>q.idx!==0&&q!==carrier&&q.pos.x*d<-22).sort((a,b)=>a.pos.x*d-b.pos.x*d).slice(0,4);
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
  // A trap by the touchline: the presser comes from inside to show him down the line, a second man
  // shuts off the line itself and a third cuts out the pass back inside. Only men close enough go.
  if(engage&&Math.abs(c.pos.z)>21&&m.press>.35){const sz=Math.sign(c.pos.z),
    spots=[new V(c.pos.x+g*1.8,0,c.pos.z-sz*1.4),new V(c.pos.x+g*8,0,clamp(c.pos.z,-32,32)),new V(c.pos.x+g*1.5,0,c.pos.z-sz*11)];
   spots.forEach((at,i)=>{const[p,dd]=nearest(teams[T],i?at:c.pos,q=>outfield(q)||used.has(q));if(!p||i&&dd>20)return;used.add(p);
    p.tgt.copy(at);if(i===0){pressers.push(p);p.sp=SPEED.press*(.9+.2*p.tend.press)}else p.sp=SPEED.run-.5});
}
  else for(let i=0;i<n;i++){const[p]=nearest(teams[T],c.pos,q=>outfield(q)||used.has(q));if(!p)break;used.add(p);
   if(i===0){if(engage)pressers.push(p);p.tgt.set(c.pos.x+g*(engage?2.2:7),0,c.pos.z*(engage?1:.8));p.sp=SPEED.press*(.9+.2*p.tend.press)}
   else{p.tgt.set(c.pos.x+g*(i===1&&n>2?1.5:5),0,c.pos.z+(i%2?3:-3));p.sp=SPEED.run-1}}}
 if(ballState==="pass"&&fly.recv){fly.recv.tgt.copy(fly.to);fly.recv.sp=SPEED.run*(.95+.1*fly.recv.tend.sprint);
  if(!fly.steal){const[m]=nearest(teams[1-fly.recv.team],fly.to,outfield);if(m){m.tgt.set(fly.to.x+DIR[fly.recv.team]*1.2,0,fly.to.z);m.sp=SPEED.press}}}
 // A loose ball: one man from each side goes for it, picked when it breaks (no switching mid-chase);
 // in his own box the keeper comes for it if he's nearer.
 if(ballState==="loose"){
  if(!fly.ch||fly.ch.some(c=>!c||c.stun>0))fly.ch=teams.map(tm=>{const[c,dc]=nearest(tm,fly.to,outfield),k=tm[0],own=-52.5*DIR[k.team];
   return Math.abs(fly.to.x-own)<16&&Math.abs(fly.to.z)<20&&flat(k.pos,fly.to)<dc?k:c});
  for(const c of fly.ch){if(!c)continue;c.tgt.copy(fly.t<1?fly.to:ball.position).setY(0);c.tgt.z=clamp(c.tgt.z,-33.5,33.5);c.sp=SPEED.run}}
 if(setPiece)lineUp(setPiece);
 for(const tm of teams){const k=tm[0];if(k!==carrier&&k.dive>0&&k.diveTo){
  if(k.diveWait>0){k.tgt.copy(k.setTo);k.sp=2.5}else{k.tgt.copy(k.diveTo);k.sp=Math.max(SPEED.keeper,flat(k.pos,k.diveTo)/.4)}}}}
const ready=sp=>sp.kind==="gk"?flat(sp.taker.pos,sp.taker.tgt)<.8:sp.kind==="pen"?flat(sp.taker.pos,sp.taker.tgt)<1&&[...sp.spots.keys()].every(p=>p.stun>0||flat(p.pos,p.tgt)<2.5):flat(sp.taker.pos,sp.at)<=1.6;
function lineUp(sp){const T=sp.team,d=DIR[T];
 // A goal kick: the other side get out of the box.
 if(sp.kind==="gk"){for(const p of teams[1-T])if(p.idx!==0&&p.tgt.x*d<-35)p.tgt.x=-35*d;
  if(!sp.taker){sp.taker=teams[T][0];sp.at=sp.spot;ball.position.set(sp.spot.x,BR,sp.spot.z)}
  sp.taker.tgt.set(sp.at.x-d*1.4,0,sp.at.z);sp.taker.sp=SPEED.jog;return}
 if(sp.kind==="pen"){
  if(!sp.taker){sp.at=sp.spot;sp.taker=penTaker(T);ball.position.set(sp.spot.x,BR,0);
   // Places on the edge of the box and behind the arc, picked once; the two sides alternate.
   const row=[];for(const z of[7.5,10,12.5,15,17.5])row.push([35,z],[35,-z]);for(const z of[0,3.5,7,10.5,14])row.push([31,z]),z&&row.push([31,-z]);row.push([28,2],[28,-2]);
   const A=teams[T].filter(p=>p.idx!==0&&p!==sp.taker),B=teams[1-T].filter(p=>p.idx!==0),mix=[];
   for(let i=0;i<Math.max(A.length,B.length);i++){if(B[i])mix.push(B[i]);if(A[i])mix.push(A[i])}
   sp.spots=new Map(mix.map((p,i)=>[p,row[i%row.length]]))}
  for(const[p,[x,z]]of sp.spots){p.tgt.set(x*d,0,z);p.sp=SPEED.run}
  sp.taker.tgt.set(sp.at.x-d*2.2,0,.6);sp.taker.sp=SPEED.jog;
  const k=teams[1-T][0];k.tgt.set(goalX(T)-d*.3,0,0);k.sp=SPEED.jog;return}
 // The taker walks to the ball and the ball is put on its spot, so nobody jumps there when it's taken.
 if(!sp.taker){const spot=sp.kind==="corner"?new V(goalX(T)-d*.5,0,sp.side*33.5):sp.spot,
   shotFk=sp.kind==="fk"&&flat(spot,new V(goalX(T),0,0))<28&&Math.abs(spot.z)<20;
  sp.at=spot;sp.taker=sp.kind==="corner"?best(T,"create"):shotFk?best(T,"shoot"):sp.kind==="throw"?thrower(T,spot):nearest(teams[T],spot,q=>q.idx===0)[0];
  ball.position.set(spot.x,BR,spot.z)}
 sp.taker.tgt.copy(sp.at).addScaledVector(new V(sp.at.x,0,sp.at.z).normalize(),.7).setY(0);sp.taker.sp=SPEED.run;
 if(sp.kind==="corner"){// The big men and runners into the box, each with a marker goal-side; a couple stay back.
  const atk=teams[T].filter(p=>p.idx!==0).sort((a,b)=>(b.slot.includes("CB")||b.slot==="ST"?1:0)-(a.slot.includes("CB")||a.slot==="ST"?1:0)).slice(0,5);
  // Spots are picked once per corner, so nobody shuffles on the spot while it's taken.
  if(!sp.spots)sp.spots={atk:atk.map(()=>52.5-rnd(6,11)),zone:[0,1,2].map(()=>rnd(-3,3))};
  atk.forEach((p,i)=>{p.tgt.set(sp.spots.atk[i]*d,0,(i-2)*2.6);p.sp=SPEED.run});
  const def=teams[1-T].filter(p=>p.idx!==0);
  atk.forEach((a,i)=>{const m=def[i+3];if(m){m.tgt.set(a.tgt.x+d*1,0,a.tgt.z+.6);m.sp=SPEED.run}});
  def.slice(0,3).forEach((m,i)=>m.tgt.set((52.5-5)*d,0,sp.spots.zone[i]));
  return}
 if(sp.kind==="fk"){// The other side stand 9 m off, the nearest few in a wall between the ball and the goal.
  const toG=new V(goalX(T),0,0).sub(sp.spot).setY(0).normalize(),wall=sp.spot.clone().addScaledVector(toG,9.15),side=new V(-toG.z,0,toG.x);
  const dg=flat(sp.spot,new V(goalX(T),0,0)),def=teams[1-T].filter(p=>p.idx!==0).sort((a,b)=>flat(a.pos,sp.spot)-flat(b.pos,sp.spot));
  def.forEach((p,i)=>{if(i<(dg<28?4:0)){p.tgt.copy(wall).addScaledVector(side,(i-1.5)*.7);p.sp=SPEED.run}
   else if(flat(p.tgt,sp.spot)<9.15)p.tgt.copy(sp.spot).addScaledVector(p.tgt.clone().sub(sp.spot).setY(0).normalize(),9.5)})}}
function carry(dt){const c=carrier;
 // A throw-in: he stands on the line with the ball over his head until he throws it.
 if(throwing){c.tgt.copy(c.pos);for(const w of showers){w.q.tgt.copy(w.at);w.q.sp=SPEED.run}hold.set(c.pos.x,2.2,c.pos.z);ball.position.lerp(hold,Math.min(1,dt*14));if((think-=dt)<=0)decide();return}
 if(c.idx===0){c.tgt.copy(c.pos);if(groundKick)hold.copy(ball.position);else hold.set(c.pos.x+DIR[att]*.45,1,c.pos.z)}
 else{
  if(burst>0)burst-=dt;
  else{const toG=new V(goalX(att),0,0).sub(c.pos).setY(0).normalize(),[nd,pd]=nearest(teams[1-att],c.pos,outfield);
   if(nd&&pd<6)toG.addScaledVector(c.pos.clone().sub(nd.pos).setY(0).normalize(),.7*(1-pd/6)).normalize();
   dir.lerp(toG,Math.min(1,dt*2.5)).normalize()}
  c.tgt.copy(c.pos).addScaledVector(dir,3);clampPitch(c.tgt);// In space a quick man runs with it nearly flat out; tight to a defender he slows to keep it close.
  if(AX(c.pos,att)>38&&Math.abs(c.pos.z)<14&&shotXg(c,att)>=.3)bigMoment(.5);
  const[nb,near]=nearest(teams[1-att],c.pos,outfield);
  if(Math.abs(c.pos.z)>24&&near<3&&Math.random()<dt*1.2){lastTouch=named=Math.random()<.5?c:nb;say(`Shepherded out by ${nb.name}`);
   return loose(new V(c.pos.x+dir.x*3,0,Math.sign(c.pos.z)*rnd(34.5,35.5)))}
  c.sp=burst>0?SPEED.burst:near>5?SPEED.dribble+1.4*c.tend.sprint:SPEED.dribble;
  hold.set(c.pos.x+dir.x*.8,BR,c.pos.z+dir.z*.8);
  // A presser goes in now and then: a side that wins its duels does so more, a tackler more again.
  const pr=pressers[0],rate=(.25+.2*TM[1-att].duel)*(.6+.8*(pr?pr.tend.tackle:0));
  if(pr&&pr.cool<=0&&flat(pr.pos,c.pos)<2.6&&Math.random()<dt*rate*pr.cal.bite){tackle(c,pr);if(ballState!=="held")return}
  // Tight on him, a presser also fouls without going to ground: a tug, a clip, a push. A man who fouls a
  // lot does it more; each side is fitted to its real fouls a match. In the box hardly ever: a tug there is a penalty.
  if(pr&&pr.cool<=0&&flat(pr.pos,c.pos)<2.2&&Math.random()<dt*.3*TFOUL[pr.team]*(.4+1.2*pr.tend.foul)*(inBoxAt(c)?.02:1)){pr.cool=2;foul(c,pr,false);return}}
 // Under pressure a side that keeps the ball moves it on quicker.
 const pr=pressers[0],hot=pr&&flat(pr.pos,c.pos)<3.5?1+2*mood(att).keep:1;
 ball.position.lerp(hold,Math.min(1,dt*14));think-=dt*hot;if(think<=0)decide()}
function move(dt){const b=ball.position;
 for(let i=extras.length-1;i>=0;i--){const p=extras[i];if(flat(p.pos,p.tgt)<.8){p.mesh.visible=false;extras.splice(i,1)}}
 for(const p of all.length&&extras.length?all.concat(extras):all){p.stun-=dt;p.down-=dt;p.cool-=dt;p.toCool=(p.toCool||0)-dt;p.dive-=dt;p.diveWait=(p.diveWait||0)-dt;p.slide-=dt;let moving=false;
  p.v=0;if(p.slide>0){p.pos.addScaledVector(p.slideDir,9*dt);moving=true;p.v=9}
  else if(p.stun<=0){const d=p.tgt.clone().sub(p.pos).setY(0),len=d.length();
   const pace=p.idx===0?1:clamp(.88+.24*(p.at("pace")-50)/50,.85,1.15);
   // He faces the ball while he shuffles into place (backpedalling a little slower); only on the ball,
   // chasing it, or sprinting a long way does he turn and run.
   const run=p===carrier||p.sp>=SPEED.run-.5&&len>4||len>9,toB=Math.atan2(b.x-p.pos.x,b.z-p.pos.z);
   const back=!run&&len>.3&&(d.x*(b.x-p.pos.x)+d.z*(b.z-p.pos.z))<-.3*len*Math.hypot(b.x-p.pos.x,b.z-p.pos.z);
   // He gets up to speed and pulls up like a man, not a switch: quicker off the mark the quicker he is,
   // slower to gain more once he is already flying, and easing in as he reaches his spot. A spot that is
   // itself moving (the man he is closing down, the shape sliding with the ball) he runs with. A keeper's
   // dive is left instant.
   // Going about his job in the shape he walks or jogs, and only runs when his spot is a long way off
   // (in real matches players are above 5.5 m/s about 3% of the time).
   const top=(p.sp===SPEED.jog&&p!==carrier?Math.min(p.sp,1+.22*len):p.sp)*pace*(back?.75:1),vel=p.vel||(p.vel=new V());
   if(!p.tp){p.tp=p.tgt.clone();p.tv=new V()}
   let tvx=(p.tgt.x-p.tp.x)/dt,tvz=(p.tgt.z-p.tp.z)/dt;if(tvx*tvx+tvz*tvz>144)tvx=tvz=0;p.tp.copy(p.tgt);
   const e=Math.min(1,dt*5);p.tv.x+=(tvx-p.tv.x)*e;p.tv.z+=(tvz-p.tv.z)*e;
   if(p.dive>0){if(len>.05){const f=Math.min(1,top*dt/len);p.pos.addScaledVector(d,f);p.v=f*len/dt;moving=len>.3}vel.set(0,0,0)}
   else{const arr=len>.05?(p===carrier?top:Math.min(top,Math.sqrt(2*MOVE.ease*Math.max(0,len-.1)))):0;
    let wx=(len>.05?d.x/len*arr:0)+(p===carrier?0:p.tv.x),wz=(len>.05?d.z/len*arr:0)+(p===carrier?0:p.tv.z);
    const wl=Math.hypot(wx,wz);if(wl>top){wx*=top/wl;wz*=top/wl}
    const cur=Math.hypot(vel.x,vel.z);let ax=wx-vel.x,az=wz-vel.z;const al=Math.hypot(ax,az),
     lim=(Math.min(wl,top)>cur?MOVE.acc*pace*(1-MOVE.fade*cur):MOVE.brake)*dt;
    if(al>lim){ax*=lim/al;az*=lim/al}vel.x+=ax;vel.z+=az;
    p.pos.x+=vel.x*dt;p.pos.z+=vel.z*dt;p.v=Math.hypot(vel.x,vel.z);moving=p.v>.6;
    if(moving&&run)p.face=Math.atan2(vel.x,vel.z)}
   if(!run&&!(p.kick>0))p.face=toB}
  else if(p.vel)p.vel.set(0,0,0)
  if(p.idx===0&&p.dive>0)p.face=Math.atan2(DIR[p.team],0);
  else if(!moving&&p.stun<=0&&!(p.kick>0))p.face=Math.atan2(b.x-p.pos.x,b.z-p.pos.z);
  const r=p.mesh.rotation;let a=p.face-r.y;a=Math.atan2(Math.sin(a),Math.cos(a));const turn=a*Math.min(1,dt*12);r.y+=turn;
  // Running round a bend he leans into it, more the faster he goes.
  const rx=p.down>0?(p.downKind==="slide"?-1.25:1):0,rz=p.dive>0&&p.diveWait<=0?p.diveSide*1.25:clamp(-turn/Math.max(dt,1e-3)*.035*(p.v||0)/8,-.22,.22),e=Math.min(1,dt*10);
  r.x+=(rx-r.x)*e;r.z+=(rz-r.z)*e;
  pose(p,moving,dt)}}
// The limbs: a run cycle that quickens with his speed, and poses for a kick, a header, a throw-in, a
// slide, a fall, a keeper setting himself, diving and holding the ball. Joints ease towards each pose.
// (A joint turned negative about x swings forward; the figure faces +z.)
function pose(p,moving,dt){const u=p.mesh.userData;if(!u.body)return;
 p.kick=(p.kick||0)-dt;p.jump=(p.jump||0)-dt;p.throwT=(p.throwT||0)-dt;
 const v=p.v||0,run=moving&&p.down<=0?clamp(v/8,.2,1):0;
 // Each step covers ground in proportion to his speed (longer strides when he sprints), so feet don't slide.
 p.ph+=moving?v*dt/(.55+.17*v)*Math.PI:dt*1.2;
 if(u.head){let hy=Math.atan2(ball.position.x-p.pos.x,ball.position.z-p.pos.z)-p.mesh.rotation.y;hy=clamp(Math.atan2(Math.sin(hy),Math.cos(hy)),-1,1);u.head.rotation.y+=(hy-u.head.rotation.y)*Math.min(1,dt*8)}
 const sw=Math.sin(p.ph),A=.12+.8*run,kb=.15+1.1*run;
 let hl=-sw*A,hr=sw*A,kl=kb*Math.max(0,Math.cos(p.ph)),kr=kb*Math.max(0,-Math.cos(p.ph)),al=sw*A*.85,ar=-sw*A*.85,az=0,lean=.18*run,
  y=moving&&p.down<=0?Math.abs(sw)*.06*run:0;
 if(p.kick>0){const t=1-p.kick/.35;hr=t<.4?.9*t/.4:.9-2.3*(t-.4)/.6;kr=t<.4?1.3*t/.4:1.3*(1-(t-.4)/.6);hl=.1;kl=.25;az=.5;lean=.1}
 if(p.jump>0){const t=1-p.jump/.6;y=Math.sin(Math.PI*t)*.55;kl=kr=.7;hl=hr=-.3;az=1.1;al=ar=-.3;lean=-.1}
 if(throwing&&p===carrier){al=ar=-2.95;az=.1;hl=hr=0;kl=kr=0;lean=-.15}
 else if(p.throwT>0){al=ar=-1.1;az=.1;lean=.25}
 if(p.down>0){if(p.downKind==="slide"){hl=-1.25;hr=-.9;kl=0;kr=.4;al=ar=.7;az=.4;lean=0}else{al=ar=-1.5;az=.2;hl=hr=.2;kl=kr=.3}}
 if(p.idx===0){
  if(p.dive>0&&p.diveWait<=0){al=ar=-3.05;az=.05;hl=hr=-.1;kl=kr=.2;lean=0;y=Math.min(1,(p.diveY||0)*.5)}
  else if(p.dive>0){hl=hr=-.45;kl=kr=.75;al=ar=-.5;az=.45;lean=.25;y=-.08}
  else if(p===carrier&&!groundKick){al=ar=-1.25;az=.1}}
 const e=Math.min(1,dt*16),to=(o,k,v)=>{o[k]+=(v-o[k])*e};
 to(u.legL.hip.rotation,"x",hl);to(u.legR.hip.rotation,"x",hr);to(u.legL.knee.rotation,"x",kl);to(u.legR.knee.rotation,"x",kr);
 to(u.armL.rotation,"x",al);to(u.armR.rotation,"x",ar);to(u.armL.rotation,"z",-(.12+az));to(u.armR.rotation,"z",.12+az);
 to(u.body.rotation,"x",lean);p.mesh.position.set(p.pos.x,y,p.pos.z);if(u.blob)u.blob.position.y=.012-y/1.25}

let running=!matchMedia("(prefers-reduced-motion: reduce)").matches,speed=1,namesOn=true;
const playB=document.getElementById("play"),speedB=document.getElementById("speed"),namesB=document.getElementById("names");
namesB.addEventListener("click",()=>{namesOn=!namesOn;namesB.setAttribute("aria-pressed",namesOn)});
playB.textContent=running?"Pause":"Play";
playB.addEventListener("click",()=>{running=!running;playB.textContent=running?"Pause":"Play"});
speedB.addEventListener("click",()=>{speed=speed>=8?1:speed*2;speedB.textContent=`Speed ${speed}×`});
// The match waits for the viewer at kick-off, half time and full time.
const gateEl=document.getElementById("gate"),gateK=document.getElementById("gateK"),gateS=document.getElementById("gateS"),gateB=document.getElementById("gateB");
let gateFn=null,fast=false;
const scoreLine=()=>`${DATA.teams[0].short} ${score[0]}–${score[1]} ${DATA.teams[1].short}  ·  xG ${stats[0].xg.toFixed(2)}–${stats[1].xg.toFixed(2)}  ·  shots ${stats[0].shots}–${stats[1].shots}`;
function gate(k,sub,btn,fn){if(fast)return fn();gateFn=fn;gateK.textContent=k;gateS.textContent=sub;gateB.textContent=btn;
 flash.classList.remove("on");gateEl.hidden=false;window.simGate=true;gateB.focus({preventScroll:true})}
function openGate(){gateEl.hidden=true;window.simGate=false;const f=gateFn;gateFn=null;if(f)f()}
gateB.addEventListener("click",openGate);
kickoff(0);gate(`${DATA.teams[0].short} v ${DATA.teams[1].short}`,`Form, last five: ${DATA.teams.map(t=>`${t.short} ${t.form.join("")}`).join("  ·  ")}  ·  90 minutes, about 15 at normal speed`,"Kick off",()=>{});
// A new match: the starting elevens again, fresh legs, no cards, the bench back on the bench.
function resetSides(){for(const p of extras)p.mesh.visible=false;extras.length=0;for(const p of all)p.mesh.visible=false;
 teams[0]=mk(0);teams[1]=mk(1);refreshAll();for(const S of subState){S.used=S.windows=S.cp=0;S.lastMin=-1;S.queue=[];S.gone.clear()}
 pressers=[];showers=[];hurtWait=[];credit=0;carrier=null;named=null;lastTouch=null;events.length=0;drawEvents()}
// For checking: play whole matches without drawing.
window.simTeams=()=>teams;window.simData=DATA;window.simState=()=>({x:ball.position.x,z:ball.position.z,bs:ballState,att,phase,sp:!!setPiece});
window.simPlay=secs=>{if(gateFn)openGate();for(let t=0;t<secs;t+=1/30)update(1/30)};
window.simRoster=()=>DATA.teams.flatMap((t,T)=>[...t.xi,...t.bench].map(s=>({T,s,gk:(s.slot||(s.positions||[])[0])==="GK",bench:!s.slot})));
window.simFast=n=>{fast=true;if(gateFn)openGate();const start=(window.results||[]).length;let guard=0;while((window.results||[]).length<start+n&&guard++<5e6)update(1/30);fast=false};

const live=document.getElementById("live");let liveT=0;
// Possession as Opta and FotMob count it: each side's share of the passes.
function showLive(){const a=stats[0],b=stats[1],tot=a.passes+b.passes||1,p0=Math.round(a.passes/tot*100);
 const row=(k,l)=>`<span>${l}</span><b>${a[k]}</b><b>${b[k]}</b>`;
 live.innerHTML=`<span></span><b>${DATA.teams[0].short}</b><b>${DATA.teams[1].short}</b><span>Possession</span><b>${p0}%</b><b>${100-p0}%</b>`+
  `<span>xG</span><b>${a.xg.toFixed(2)}</b><b>${b.xg.toFixed(2)}</b>`+row("big","Big chances")+row("shots","Shots")+row("onTarget","On target")+row("passes","Passes")+`<span>Pass accuracy</span><b>${a.passes?Math.round(a.passOk/a.passes*100):0}%</b><b>${b.passes?Math.round(b.passOk/b.passes*100):0}%</b>`+row("dribbles","Take-ons")+row("tackles","Tackles won")+
  row("intercepts","Interceptions")+row("fouls","Fouls")+row("yellow","Yellow cards")+row("red","Red cards")+row("corners","Corners")+row("offsides","Offsides")+row("headers","Headed shots")+row("saves","Saves")}
// The ball rolls: it turns about the axis across its path, by the distance over its radius.
const lastBall=new V(),spinAx=new V();
function spinBall(){const dx=ball.position.x-lastBall.x,dz=ball.position.z-lastBall.z,l=Math.hypot(dx,dz);
 if(l>1e-4&&l<5){spinAx.set(dz,0,-dx).normalize();ball.rotateOnWorldAxis(spinAx,l/BR)}lastBall.copy(ball.position)}
function update(dt){simTime+=dt;if(slowHold>0)slowHold-=dt;if(!fast)spinBall();
 // 90 minutes in about 15 at normal speed: real-match numbers of passes, touches, shots and take-ons.
 if(boardT>0&&(boardT-=dt)<=0&&(phase==="play"||setPiece?.kind==="pen"||/CARD/.test(flash.textContent)))flash.classList.remove("on");
 if(phase==="play"){clock+=dt*6/60;
  if(ballState==="held"||ballState==="pass")stats[att].poss+=dt;
  upkeep(dt);
  if(hurtWait.length&&(ballState==="held"||ballState==="loose")&&(stopT+=dt)>2.5)stopPlay();
  // Added time, from what happened in the half (goals and stoppages), shown on the board at 45 and 90.
  const end=half===1?45:90;
  if(clock>=end&&added[half-1]==null){const g=score[0]+score[1]-(half===2?goalsAtHT:0);
   added[half-1]=half===1?clamp(Math.round(1+.5*g+credit+rnd(0,1.8)),1,5):clamp(Math.round(3+.5*g+credit+rnd(0,2.8)),3,10);credit=0;
   flash.style.color="";flash.textContent=`+${added[half-1]}`;flash.classList.add("on");boardT=1.6;say(`${added[half-1]} minutes added`)}
  if(added[half-1]!=null&&clock>=end+added[half-1]&&ballState!=="shot"&&ballState!=="pass"){
   if(half===1){// Half time: a break, then the sides swap ends and the other side kicks off.
    flash.style.color="";flash.textContent="HALF TIME";flash.classList.add("on");say("Half time");setPiece=null;goalsAtHT=score[0]+score[1];
    dead(2.5,()=>{half=2;clock=45;DIR.reverse();kickoff(1);say("Second half");
     gate("Half time",scoreLine(),"Start second half",()=>{})})}
   else{flash.style.color="";flash.textContent="FULL TIME";flash.classList.add("on");say("Full time");setPiece=null;
    (window.results=window.results||[]).push({score:[...score],stats:JSON.parse(JSON.stringify(stats)),events:events.map(e=>({...e}))});
    dead(2.5,()=>gate("Full time",scoreLine(),"Play again",()=>{score=[0,0];hs.textContent=as.textContent="0";clock=0;half=1;added=[null,null];goalsAtHT=0;if(DIR[0]!==1)DIR.reverse();
     stats[0]=blank();stats[1]=blank();resetSides();kickoff(0);showLive()}))}}}
 // A set piece waits (up to 3 s more) for its taker to reach the ball.
 // A penalty also waits for everyone to be outside the box (up to 6 s more).
 else{wait-=dt;const sp=setPiece,notReady=sp&&sp.taker&&!ready(sp);if(wait<=0&&notReady)sp.extra=(sp.extra||0)+dt;
  if(wait<=0&&!(notReady&&sp.extra<(sp.kind==="pen"?6:3))){phase="play";flash.classList.remove("on");afterDead()}}
 {const end=half===1?45:90;clk.textContent=clock>=end?`${end}+${Math.min(added[half-1]??0,Math.floor(clock-end)+1)}'`:`${Math.floor(clock)}'`}
 if(ballState==="pass"||ballState==="shot"||ballState==="loose"){
  if(fly.t<1){fly.t=Math.min(1,fly.t+dt/fly.dur);const k=ballState==="loose"?1-(1-fly.t)**2:fly.t;
   ball.position.lerpVectors(fly.from,fly.to,k);ball.position.y=fly.from.y*(1-k)+fly.to.y*k+fly.loft*4*k*(1-k)+BR;
   if(fly.t>=1&&ballState!=="loose")arrive()}
  if(ballState==="loose"){
   if(!outOfPlay()&&fly.t>.25&&ball.position.y<1.2&&!fly.goingOut){const[p,d]=nearest(all,ball.position,q=>q.stun>0);if(p&&d<1.1){const reb=fly.rebound;give(p);
    if(reb&&goalDist(p.pos,p.team)<18&&p.idx!==0){p.rebound=simTime+1.2;think=.05}}}}}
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
 <p class="mgr">${t.manager} · ${t.formation} · ${t.tactics.pressing} press, ${t.tactics.tempo} tempo${t.managerStyle?` (his sides: possession ${Math.round(t.managerStyle.possession*100)}, pressing ${Math.round(t.managerStyle.pressing*100)}, directness ${Math.round(t.managerStyle.directness*100)} of 100)`:""} · form ${t.form.join(" ")}${T===0?" · at home":""}</p>
 <h3>How they play (bar = rank among the 20 clubs, fuller = more)</h3><ul class="bars">${bars}</ul><h3>Starting XI and tendencies (vs players in his position)</h3><ul class="xi">${xi}</ul></div>`}).join("");
