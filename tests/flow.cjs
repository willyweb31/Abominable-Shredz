// Run with node tests/flow.cjs. Checks close calls, Flow and Full Send, trick strings, goals, the longest-run
// marker and frame-rate independent steering. See tests/harness.cjs for the stubs.
const assert = require('node:assert/strict');
const {load, memoryStorage} = require('./harness.cjs');
const tick = (game, dt = 1/60) => { game.step(dt); game.render(); if(game.G.state === 'run' || game.G.state === 'caught') game.updateHud(); };
const settle = () => new Promise(setImmediate);
function quietRun(game, seed){
  game.startRun(seed); game.clearEnts();
  Object.assign(game.G,{rowGap:Infinity, nextThrow:Infinity, nextPower:Infinity, nextRamp:Infinity, mile:Infinity});
}
const fresh = (opts = {}) => { const storage = memoryStorage(); return {game:load({storage, saved:{tutorialSeen:true}, ...opts}), storage}; };

function ramp(game){
  const {G} = game; Object.assign(G,{x:0, tx:0, vx:0, mercy:0});
  const r = game.addEnt('ramp',0,-6);
  for(let i=0;i<60 && !r.done;i++) tick(game);
  assert.equal(G.launch,'ramp');
}
const land = game => { for(let i=0;i<120 && (game.G.jy > 0 || game.G.vy > 0);i++) tick(game); assert.equal(game.G.jy,0); };
const fly = (game, s) => { for(let i=0;i<Math.round(s*60);i++) tick(game); };

async function main(reduced){
  /* ---------- close calls, at every step rate ---------- */
  for(const dt of [.034,1/30,1/60,1/120]){
    const {game} = fresh({reduced}), {G} = game;
    // The tree's half width plus the rider's is .8 m, so these leave gaps of .1, .5 and 1 m, and a crash.
    for(const [x,call] of [[.9,true],[1.3,true],[1.8,false],[.5,null]]){
      quietRun(game); game.addEnt('tree',x,-10);
      for(let i=0;i<150 && G.ents.length;i++) tick(game,dt);
      assert.equal(G.stats.close,call ? 1 : 0,`tree at ${x}, dt ${dt}`);
      assert.equal(G.bonus,call ? 10 : 0);
      assert.ok(Math.abs(G.flow-(call ? game.FLOW.close : 0)) < 1e-9);
      assert.equal(G.gap < game.DIFFS.blue.startGap,call === null);
    }
    // Going over a log fills some Flow but is not a close call.
    quietRun(game); game.addEnt('log',0,-6);
    for(let i=0;i<200 && G.ents.length;i++){ if(G.ents[0].z > -3.4 && G.jy === 0 && !G.ents[0].edge) game.jump(); tick(game,dt); }
    assert.equal(G.stats.close,0); assert.ok(Math.abs(G.flow-game.FLOW.clear) < 1e-9,`cleared log, dt ${dt}`);
  }
  {
    // Streaks raise the points to a cap, then lapse with time or a crash.
    const {game} = fresh({reduced}), {G} = game;
    quietRun(game);
    const near = () => { const e = game.addEnt('tree',1,-2); for(let i=0;i<30 && G.ents.includes(e);i++) tick(game); };
    for(let i=0;i<6;i++) near();
    assert.equal(G.streak,6); assert.equal(G.bonus,10+20+30+40+50+50);
    fly(game,game.CLOSE.window+.1); assert.equal(G.streak,0);
    near(); assert.equal(G.streak,1);
    const flow = G.flow; G.mercy = 0; game.hit('soft');
    assert.equal(G.streak,0); assert.ok(Math.abs(G.flow-flow*game.FLOW.hitKeeps) < 1e-9);
    // No credit while a hit's protection lasts.
    const n = G.stats.close; near(); assert.equal(G.stats.close,n);
  }

  /* ---------- Full Send ---------- */
  {
    const {game} = fresh({reduced}), {G} = game;
    quietRun(game);
    const tap = (dx = 0, ms = 90) => { game.touch('down',190,550,0); if(dx) game.touch('move',190+dx,550,ms/2); game.touch('up',190+dx,550,ms); };
    G.flow = .99; tap(); assert.equal(G.boost,0,'A part-full bar does nothing');
    game.addFlow(.5); assert.equal(G.flow,1); tick(game); assert.equal(game.$('send').hidden,false);
    tap(30); assert.equal(G.boost,0,'Steering is not a tap'); tap(0,400); assert.equal(G.boost,0,'Resting a thumb is not a tap');
    game.pause(); assert.equal(game.sendIt(),false); game.resume();
    G.gap = .4; tap();
    assert.equal(G.flow,0); assert.equal(G.boost,game.SEND.time); assert.ok(Math.abs(G.gap-.7) < 1e-9);
    game.addFlow(1); assert.equal(G.flow,0,'Flow does not refill mid-send');
    // Obstacles smash for points and never hurt.
    G.tx = 0; G.x = 0; const bonus = G.bonus, gap = G.gap;
    game.addEnt('cat',G.x,-4); fly(game,.4);
    assert.equal(G.stats.smash,1); assert.equal(G.bonus,bonus+game.SEND.smash); assert.ok(G.gap >= gap); assert.equal(G.stumbleT,0);
    while(G.boost > 0) tick(game);
    assert.equal(G.sending,false); assert.ok(G.mercy > .4,'A moment of grace follows');
    fly(game,.6); assert.equal(G.mercy,0);
    game.startPractice(); G.flow = 1; assert.equal(game.sendIt(),false,'Not in practice');
    game.startRun(); assert.equal(G.flow,0);
  }

  /* ---------- trick strings ---------- */
  {
    const {game} = fresh({reduced}), {G} = game;
    const string = (...moves) => {   // [seconds to wait, kind, dir]
      ramp(game);
      for(const [wait,kind,dir,ok=true] of moves){ fly(game,wait); assert.equal(game.startTrick(kind,dir),ok,`${kind} after ${wait}`); }
      land(game);
    };
    quietRun(game);
    string([0,'grab'],[.2,'grab']); assert.equal(G.stats.flips,1); assert.equal(G.flakes,6); assert.equal(G.bonus,65);
    assert.match(game.$('toast').textContent,/^Grab \+ Backflip · \+6 flakes/);
    quietRun(game); string([0,'spin',1],[.3,'spin',1]); assert.equal(G.stats.sevens,1); assert.match(game.$('toast').textContent,/^720 · \+6/);
    quietRun(game); string([0,'spin',1],[.3,'spin',-1]); assert.equal(G.stats.sevens,0); assert.match(game.$('toast').textContent,/^360 \+ 360/);
    quietRun(game); string([0,'spin',1],[.1,'grab',1,false]); assert.equal(G.flakes,3,'Too early to queue');
    // An unfinished second trick keeps the first one's pay and the chain.
    quietRun(game); string([0,'grab'],[.62,'grab']); assert.equal(G.flakes,2); assert.equal(G.chain,1); assert.equal(G.stats.flips,0);
    // A crash in the air loses the whole string.
    quietRun(game); ramp(game); game.startTrick('grab'); fly(game,.3); game.startTrick('spin',1); G.mercy = 0; game.hit('soft'); land(game);
    assert.equal(G.flakes,0); assert.equal(G.tricks.length,0);
    // The flip turns once and leaves the rider level; Reduce Motion never turns.
    quietRun(game); ramp(game); game.startTrick('grab'); fly(game,.2); game.startTrick('grab');
    let turned = 0; while(G.jy > 0){ tick(game); turned = Math.max(turned,game.rider.rotation.x); }
    tick(game); assert.equal(turned > 5,!reduced); assert.equal(game.rider.rotation.x,0);
  }

  /* ---------- double tap 360 ---------- */
  {
    const {game} = fresh({reduced}), {G} = game;
    const tap = (x,t) => { game.touch('down',x,550,t); game.touch('up',x,550,t+60); };
    for(const [x,dir] of [[90,-1],[300,1]]){
      quietRun(game); ramp(game); G.flow = 1; tick(game); assert.equal(game.$('send').hidden,true,'No send prompt in the air');
      tap(x,1000); assert.equal(G.trick,null); assert.equal(G.boost,0,'One tap in the air does nothing');
      tap(x,1150); assert.equal(G.trick.kind,'spin'); assert.equal(G.trick.dir,dir);
      land(game); assert.equal(G.flakes,3); assert.equal(G.boost,0);
      tick(game); assert.equal(game.$('send').hidden,false); tap(x,3000); assert.ok(G.boost > 0,'On the snow a tap sends');
    }
    quietRun(game); ramp(game); tap(190,1000); tap(190,1600); assert.equal(G.trick,null,'Slow taps are not a double tap');
    // A double tap that ends just after landing never sends.
    quietRun(game); ramp(game); G.flow = 1; tap(190,5000); assert.equal(G.trick,null); land(game); tap(190,5200); assert.equal(G.boost,0);
    // The 360 carries the rider further than a grab, then the speed settles. A crash ends the push.
    const far = kind => { quietRun(game); ramp(game); G.speed = 20; const d = G.dist; game.startTrick(kind,1); fly(game,1.2); return [G.dist-d,G.speed]; };
    const [spin,after] = far('spin'), [grab] = far('grab');
    assert.ok(spin-grab > 2 && spin-grab < 6,`360 gains ${spin-grab} m`); assert.ok(after < 21);
    quietRun(game); ramp(game); game.startTrick('spin',1); G.mercy = 0; game.hit('soft'); assert.equal(G.push,0);
    // Rocks do damage on every rating.
    for(const diff of ['blue','black','double']){
      game.S.diff = diff; quietRun(game); const gap = G.gap, rock = game.addEnt('rock',0,-3); fly(game,.25);
      assert.ok(rock.done && G.gap < gap-.2,`rock damage on ${diff}`);
    }
  }

  /* ---------- goals ---------- */
  {
    const {game, storage} = fresh({reduced}), {G,S} = game;
    quietRun(game);
    G.dist = 1200; G.stats.close = 4; G.flakes = 7; tick(game);
    assert.equal(game.$('toast').textContent,'Goal done · +15 flakes');
    game.caught(); await settle();
    assert.equal(S.wallet,7+15); assert.deepEqual(JSON.parse(JSON.stringify(S.goals)),{next:4, active:[{i:3,p:0},{i:1,p:4},{i:2,p:0}]});
    assert.deepEqual(JSON.parse(storage.data.get('fall-line-yeti.v2')).goals,JSON.parse(JSON.stringify(S.goals)));
    for(let i=0;i<90 && G.state === 'caught';i++) tick(game);
    assert.match(game.$('oGoals').innerHTML,/✓ Ride 1,000 m/);
    game.settleRun(true); await settle(); assert.equal(S.wallet,22,'Goals pay once');
    // Totals carry over and finish across runs. A failed save pays nothing until the retry, then once.
    quietRun(game); G.stats.close = 6; storage.failing = true; game.caught(); await settle();
    assert.equal(S.wallet,22); assert.equal(S.goals.active[1].p,4);
    storage.failing = false; game.$('bRetrySave').click(); await settle();
    assert.equal(S.wallet,32); assert.equal(S.goals.active[1].i,4);
    // Fixed seeds are replays, so goals ignore them. So does practice.
    const before = JSON.stringify(S.goals);
    quietRun(game,5); G.stats.sends = 3; G.stats.tricks = 50; tick(game); game.caught(); await settle();
    assert.equal(JSON.stringify(S.goals),before); assert.equal(S.wallet,32);
    game.startPractice(); G.stats.tricks = 50; tick(game); game.toMenu(); assert.equal(JSON.stringify(S.goals),before);
    const again = load({reduced, storage}); assert.equal(JSON.stringify(again.S.goals),before,'Goals survive a relaunch');
    // The list repeats with higher targets, and damaged saves start over.
    assert.equal(game.goalAt(game.GOALS.length).n,1500);
    for(const bad of [null,7,{},{next:3,active:[]},{next:3,active:[{i:0,p:0},{i:0,p:0},{i:1,p:0}]},{next:2,active:[{i:0,p:0},{i:1,p:0},{i:5,p:0}]},{next:3,active:[{i:0,p:-1},{i:1,p:0},{i:2,p:0}]}])
      assert.equal(game.readGoals(bad).next,3);
    for(let i=0;i<game.GOALS.length*3;i++){ const g = game.goalAt(i); assert.ok(g.n > 0 && g.pay > 0 && !/undefined|NaN/.test(g.label)); }
  }
  {
    // Passing the longest run is announced once, and only when there is one worth marking.
    const {game} = fresh({reduced, saved:{tutorialSeen:true, bestDist:{blue:400}}}), {G} = game;
    quietRun(game); assert.equal(G.bestAt,400);
    G.dist = 399.9; tick(game); assert.equal(G.bestAt,0); assert.equal(game.$('toast').textContent,'Longest run yet!');
    game.S.diff = 'black'; quietRun(game); assert.equal(G.bestAt,0);
  }
  {
    // The same steering input lands in the same place at 30, 60 and 120 steps per second.
    const {game} = fresh({reduced}), {G} = game, at = hz => { quietRun(game); G.tx = 4.2; for(let i=0;i<hz*.2;i++) tick(game,1/hz); return G.x; };
    const x = [30,60,120].map(at);
    assert.ok(Math.max(...x)-Math.min(...x) < .22,`glide spread ${x}`);
    for(const rate of [10,14,20]) assert.ok(Math.abs(1-(1-game.ease(rate,1/120))**2-game.ease(rate,1/60)) < 1e-12);
  }
  {
    // Tinted and untinted instances must not share a material: once drawn in the wrong order, every later frame throws.
    const {game} = fresh({reduced}), tinted = new Map();
    game.scene.traverse(o => { if(!o.isMesh) return; const has = !!o.instanceColor, was = tinted.get(o.material); assert.ok(was === undefined || was === has,'A material mixes tinted and untinted instances'); tinted.set(o.material,has); });
    assert.ok([...tinted.values()].includes(true),'The resort flags are tinted');
    // A frame that throws still asks for the next one, so an error cannot freeze a run. The error is not hidden.
    quietRun(game); const before = game.window.frames, render = game.camera.lookAt;
    game.camera.lookAt = () => { throw new Error('draw failed'); };
    assert.throws(() => game.frame(16),/draw failed/); assert.equal(game.window.frames,before+1);
    game.camera.lookAt = render; game.frame(33); assert.equal(game.window.frames,before+2);
  }
  {
    // Hitting an animal costs as much as a tree. It gallops off unharmed: Full Send, wax and shields only startle it.
    const {game} = fresh({reduced}), {G} = game;
    for(const kind of ['moose','bear']) for(const how of ['plain','shield','boost']){
      quietRun(game); Object.assign(G,{x:0, tx:0, mercy:0, gap:1, shield:how === 'shield', boost:how === 'boost' ? 3 : 0});
      const e = game.addEnt(kind,8,-20,{x0:8,x1:0}); for(let i=0;i<90 && !e.done;i++) tick(game);
      assert.ok(e.done && e.fled && !e.gone,`${kind} ${how}`); assert.equal(G.gap < .9,how === 'plain'); assert.equal(G.stats.smash,0);
      const x = e.m.position.x; fly(game,.3); assert.ok(e.m.position.x > x+.2,'It runs back the way it came');
    }
    // Riding by at a distance does nothing.
    quietRun(game); Object.assign(G,{x:-3, tx:-3, mercy:0, gap:1}); const e = game.addEnt('moose',8,-20,{x0:8,x1:1.5}); fly(game,2); assert.ok(!e.fled); assert.equal(G.crash,null);
  }
  console.log('Flow checks passed with Reduce Motion',reduced ? 'on' : 'off');
}
(async () => { for(const reduced of [false,true]) await main(reduced); })().catch(e => { console.error(e); process.exit(1); });
