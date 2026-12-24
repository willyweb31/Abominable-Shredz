// Run with node tests/mountain.cjs [seeds per rating] [distance]. Phase 4 checks: the six sections and their
// transitions, section terrain, ice traction, the yeti's three moves at 30, 60 and 120 steps per second, and
// seeded course replays with a bot. Defaults: 150 seeds per rating to 3,500 m (about a minute in all).
// The spec's full pass is node tests/mountain.cjs 1000 3500 (about three minutes).
// To look at one failure: node tests/mountain.cjs trace <rating> <seed> <from m> <to m> [steps/s].
// To run parts in parallel: node tests/mountain.cjs <seeds> <distance> rules | <rating> [steps/s].
// See tests/harness.cjs for the stubs.
const assert = require('node:assert/strict');
const {load} = require('./harness.cjs');

const SEEDS = Number(process.argv[2]) || 150;
const TO = Number(process.argv[3]) || 3500;
// Optional parts, so slow runs can go side by side: 'rules' (no replays) or a rating, then steps per second.
const PART = process.argv[4], HZ = Number(process.argv[5]) || 0;
const RATINGS = ['blue','black','double'];

const tick = (game, dt = 1/60) => {
  game.step(dt); game.render();
  if(game.G.state === 'run' || game.G.state === 'caught') game.updateHud();
};
// A run with no generated rows, moves or power-ups, so each check controls the slope.
function quietRun(game, seed = 1){
  game.startRun(seed);
  game.clearEnts();
  Object.assign(game.G,{rowGap:Infinity, nextThrow:Infinity, nextPower:Infinity, nextRamp:Infinity});
}
const hitsOf = G => G.stumbleT === .6;   // hit() sets exactly .6 on damage; the next step counts it down

function sections(reduced){
  const game = load({reduced});
  const {G,S} = game;
  S.muted = true;
  /* ---------- the section table ---------- */
  const names = [[0,'Alpine Summit'],[499.9,'Alpine Summit'],[500,'Pine Forest'],[999,'Pine Forest'],[1000,'Frozen Canyon'],
    [1499,'Frozen Canyon'],[1500,'Ski Resort'],[2000,'Avalanche Zone'],[2499,'Avalanche Zone'],[2500,'Night Mountain'],[2999,'Night Mountain']];
  quietRun(game, 7);
  for(const [d,name] of names) assert.equal(game.sectionAt(d),name,`section at ${d} m`);
  // The mountain never settles: every lap of 3,000 m visits all five daytime places and one night, and no layout follows itself.
  for(let seed=1; seed<200; seed++){
    quietRun(game, seed);
    let prev = null; const orders = new Set();
    for(let lap=0;lap<8;lap++){
      const names = [];
      for(let k=0;k<6;k++){
        const i = lap*6+k, s = game.sectionOf(i*500+1);
        assert.equal(s.name === 'Night Mountain',k === 5,`seed ${seed}: night ends each lap`);
        if(i === 5) assert.equal(s.layout,'forest');
        assert.notEqual(s.layout,prev,`seed ${seed}: ${s.layout} twice at ${i*500} m`);
        names.push(s.name); prev = s.layout;
      }
      assert.equal(new Set(names).size,6); orders.add(names.join());
    }
    assert.ok(orders.size >= 4,'Later laps come in different orders');
  }
  // The same seed always gives the same order.
  quietRun(game, 99); const a = [8,9,10,11,12].map(i => game.sectionOf(i*500).layout);
  quietRun(game, 5); quietRun(game, 99);
  assert.deepEqual([8,9,10,11,12].map(i => game.sectionOf(i*500).layout),a);

  /* ---------- transitions: one announcement, no payout or combo change, landmarks and palettes ---------- */
  const fogOf = () => game.scene.fog.color.getHex();
  quietRun(game, 3);
  tick(game);
  const summitFog = fogOf();
  const before = game.scene.children.length, worldCount = game.world.children.length, geoCount = game.geoCount();
  const expect = {1000:'1,000 m · Frozen Canyon', 1500:'1,500 m · Ski Resort', 2000:'2,000 m · Avalanche Zone', 2500:'2,500 m · Night Mountain', 3000:null};
  for(const [b, text] of Object.entries(expect).map(([b,t]) => [Number(b),t])){
    for(const mode of ['air','boost','pause','capture']){
      quietRun(game, 3);
      Object.assign(G,{dist:b-60, mile:b, chain:2, flakes:5, bonus:20, gap:.8});
      // 50 m before the boundary its landmark shows; the palette starts to blend.
      tick(game);
      const mark = game.LANDMARKS[{'Pine Forest':1,'Frozen Canyon':2,'Ski Resort':3,'Avalanche Zone':4,'Night Mountain':5,'Alpine Summit':6}[game.sectionAt(b)]];
      assert.equal(mark.visible,false);
      G.dist = b-49; tick(game);
      assert.ok(mark.visible,`landmark for ${b} m`);
      assert.equal(game.LANDMARKS.filter(m => m && m.visible).length,1);
      if(b === 2500) assert.equal(mark,game.LANDMARKS[5],'Night starts at the illuminated arch');
      G.dist = b-1;
      if(mode === 'air'){ game.jump(); game.step(1/120); assert.ok(G.jy>0 && G.dist < b); }
      if(mode === 'boost') G.boost = 2;
      if(mode === 'capture') G.gap = .02;
      const flakes = G.flakes, chain = G.chain, bonus = G.bonus;
      if(mode === 'pause'){
        G.dist = b-.01; game.pause();
        for(let i=0;i<20;i++) tick(game);
        assert.equal(G.mile,b,'Paused runs do not cross');
        game.resume();
      }
      let announced = 0, lastMile = G.mile;
      for(let i=0;i<120;i++){
        tick(game);
        if(G.mile !== lastMile){ announced++; lastMile = G.mile; }
      }
      assert.equal(announced,1,`one announcement at ${b} m (${mode})`);
      assert.equal(game.$('toast').textContent,text || '3,000 m · '+game.sectionAt(3000));
      assert.equal(G.flakes,flakes,'Crossing pays nothing');
      assert.equal(G.bonus,bonus);
      assert.equal(G.chain,chain,'Crossing keeps the combo');
      assert.equal(G.state,'run');
      assert.equal(game.$('hSection').textContent,game.sectionAt(G.dist));
      assert.equal(G.reached,b/500 | 0);
    }
  }
  // Ending a run just short of a boundary uses the last playable distance for its section.
  quietRun(game, 3); G.dist = 1499.7; game.caught();
  assert.equal(G.result.section,'Frozen Canyon'); assert.equal(G.result.dist,1499);
  for(let i=0;i<90;i++) tick(game);
  assert.match(game.$('overDiff').textContent,/Frozen Canyon/);
  // Palettes: night is dark with lamps and northern lights; avalanche shows its powder cloud.
  quietRun(game, 3); G.dist = 2700; tick(game);
  const night = game.scene.fog.color;
  assert.ok(night.r+night.g+night.b < .8,'Night fog is dark');
  assert.ok(game.mountain.fx.aurora.visible && game.mountain.fx.aurora.material.opacity>.8);
  G.dist = 2200; tick(game);
  assert.ok(game.mountain.fx.powder.visible && !game.mountain.fx.aurora.visible);
  // Gusts come and go in the Avalanche Zone (static haze under Reduce Motion), and stay beyond 70 m.
  let gusts = 0, was = 0;
  for(let i=0;i<900;i++){ G.dist = 2200; G.mercy = 9; tick(game); if(G.gust>0 && !was) gusts++; was = G.gust; assert.ok(G.gust <= 2); }
  if(reduced) assert.equal(gusts,0); else assert.ok(gusts >= 2,'Gusts alternate with clear stretches');
  for(const m of game.mountain.fx.spray) assert.ok(m.position.z < -70 - 8,'Spray stays beyond the nearest 70 m');
  // Halfway through a blend the fog lies between both palettes.
  G.dist = 1000; tick(game);
  const mid = fogOf(); G.dist = 900; tick(game); const forest = fogOf(); G.dist = 1100; tick(game); const canyon = fogOf();
  assert.ok(mid !== forest && mid !== canyon);
  // Quiet runs spawn nothing, so every object and geometry here was built before the first transition.
  assert.equal(game.world.children.length,worldCount,'No scenery is created at transitions');
  assert.equal(game.geoCount(),geoCount);
  // Menu, practice and a new run all return to the Summit. Scenery is built once: crossing every section adds nothing.
  for(const reset of [() => game.toMenu(), () => game.startPractice(), () => game.startRun(4)]){
    quietRun(game, 3); G.dist = 2800; tick(game);
    reset(); tick(game);
    assert.equal(fogOf(),summitFog);
    assert.ok(!game.mountain.fx.aurora.visible && !game.mountain.fx.powder.visible);
    assert.ok(game.LANDMARKS.every(m => !m || !m.visible));
  }
  assert.equal(game.scene.children.length,before);
  game.toMenu();
  console.log('Sections passed with Reduce Motion',reduced?'on':'off');
}

/* ---------- section terrain ---------- */
function terrain(){
  const game = load({});
  const {G,S} = game;
  S.muted = true;
  // Ice: grounded lateral response eases at 14/s instead of 20/s on Black and Double; Blue is visual only.
  for(const diff of RATINGS){
    S.diff = diff;
    const response = onIce => {
      quietRun(game, 2);
      Object.assign(G,{dist:1100, x:0, tx:4.2, vx:0, speed:30});
      if(onIce) game.addEnt('ice',0,10,{len:20});
      game.step(1/60);
      return G.vx;
    };
    const snow = response(false), ice = response(true);
    if(diff === 'blue') assert.equal(ice,snow,'Blue ice is visual only');
    else assert.ok(Math.abs(ice/snow - 14/20) < 1e-9,`ice traction on ${diff}`);
    // Leaving the strip restores the normal response; jumping over it ignores it.
    quietRun(game, 2);
    Object.assign(G,{dist:1100, x:0, tx:0, speed:30});
    game.addEnt('ice',0,.2,{len:1});
    game.step(1/60); assert.equal(G.onIce,diff !== 'blue');
    for(let i=0;i<10;i++) game.step(1/60);
    assert.equal(G.onIce,false);
  }
  S.diff = 'black';
  // Drive the generator directly across every section: features stay in their sections, the first two rows
  // after a boundary are familiar, and chute walls leave a corridor three lanes wide that holds the line.
  const seen = {};
  for(let seed=1; seed<=80; seed++){
    game.startRun(seed); game.clearEnts();
    Object.assign(G,{nextThrow:Infinity, nextPower:Infinity});
    let lastIdx = -1, sinceBoundary = 0, course = 0;
    while(course < 6600){
      const gap = 26;
      G.dist = Math.max(0,course-135);
      const runway = game.spawnRow(G.dist-course, gap), row = G.rowLog.at(-1);
      const idx = Math.floor(row.course/500);
      if(idx !== lastIdx){ lastIdx = idx; sinceBoundary = 0; }
      if(sinceBoundary++ < 2) assert.ok(['familiar','ramp'].includes(row.template),`seed ${seed}: row ${sinceBoundary} after ${idx*500} m is ${row.template}`);
      (seen[row.template] ||= new Set()).add(game.sectionOf(row.course).layout);
      const walls = G.ents.filter(e => e.kind === 'wall');
      for(const w of walls) assert.ok(Math.abs(row.px-w.x)-w.widthScale >= 1.3-1e-9,'The line stays clear of the rock face');
      if(walls.length === 2 && walls.every(w => w.widthScale > 1.5)) assert.ok((walls[1].x-walls[1].widthScale)-(walls[0].x+walls[0].widthScale) >= 3*2.1);
      for(const e of G.ents) if(e.kind === 'ice') assert.ok(Math.floor((row.course+e.len)/500) === idx,'Ice ends inside its section');
      game.clearEnts();
      course += Math.max(runway || 0, gap);
    }
  }
  // Animals are rare: never in the first section, at most one in a section, and the line stays well clear of the whole walk in.
  let sections = 0, beasts = 0; const kinds = new Set();
  for(let seed=1; seed<=150; seed++){
    game.startRun(seed); game.clearEnts(); Object.assign(G,{nextThrow:Infinity, nextPower:Infinity});
    const per = {}; let course = 0;
    while(course < 3500){
      G.dist = Math.max(0,course-135); const runway = game.spawnRow(G.dist-course,26), row = G.rowLog.at(-1), idx = Math.floor(row.course/500);
      for(const e of G.ents.filter(e => e.kind === 'moose' || e.kind === 'bear')){
        assert.ok(idx > 0,'No animals in the first section'); per[idx] = (per[idx] || 0)+1; kinds.add(e.kind); beasts++;
        assert.equal(row.template,'animal'); assert.equal(row.block,null);
        assert.ok(Math.abs(e.x0) > 8 && Math.sign(e.x0-row.px) === Math.sign(e.x1-row.px),'It never crosses the line');
        assert.ok(Math.abs(e.x1-row.px) > 1.05+.25+1,'It stops well short of the line');
        for(const o of G.ents) if(!['flake','shield','wax','ramp','ice'].includes(o.kind) && o !== e) assert.ok(Math.abs(o.x-row.px) > 1.2,'The line is open');
      }
      game.clearEnts(); course += Math.max(runway || 0,26);
    }
    assert.ok(Object.values(per).every(n => n === 1)); sections += 6;
  }
  assert.equal(kinds.size,2); assert.ok(beasts/sections > .2 && beasts/sections < .45,`${beasts} animals in ${sections} sections`);
  console.log(`Animals: ${beasts} in ${sections} sections, about one every ${Math.round(sections*500/beasts)} m`);
  const where = t => [...(seen[t] || [])].sort().join(',');
  assert.equal(where('clearing'),'forest'); assert.equal(where('chute'),'canyon'); assert.equal(where('ice'),'canyon');
  assert.equal(where('crossing gate'),'resort'); assert.equal(where('crossing skier'),'resort');
  console.log('Terrain passed:',Object.keys(seen).sort().join(', '));
}

/* ---------- the yeti's moves ---------- */
function moves(reduced){
  const game = load({reduced});
  const {G,S} = game;
  S.muted = true; S.diff = 'black';
  const drop = {ball:game.DIFFS.black.soft*.75, split:game.DIFFS.black.soft*.75, swipe:game.DIFFS.black.soft*.5};
  let runs = 10;
  const setup = (x, gap = .6) => {
    quietRun(game, ++runs);
    Object.assign(G,{dist:1200, x, tx:x, vx:0, gap, speed:34, nextThrow:Infinity, mile:Infinity});
    tick(game);
  };
  for(const dt of [1/30,1/60,1/120]){
    for(const x of [-4.2,0,4.2]){
      for(const kind of ['ball','split','swipe']){
        for(const response of ['stay','escape','jump','shield','pause','fastdrop','damage','capture','restart','menu']){
          if(kind === 'split' && response === 'jump') continue;   // covered by ball: same height rule
          setup(x);
          const plan = game.planAttack(kind);
          assert.ok(plan,`${kind} at ${x} should have an escape`);
          assert.ok(plan.xs.every(z => Math.abs(plan.escape - z) >= game.MOVES[kind].r),'The escape is unmarked');
          if(kind === 'split'){ assert.equal(plan.xs.length,2); assert.notEqual(plan.xs[0],plan.xs[1]); }
          game.launchAttack(plan);
          const A = G.attack, T = A.T;
          assert.equal(A.kind,kind);
          if(kind === 'swipe'){ assert.ok(game.strip.visible); assert.equal(game.$('cue').textContent,'Move or jump'); assert.equal(game.$('cue').hidden,false); }
          else { assert.equal(G.balls.length,kind === 'split' ? 2 : 1); if(kind === 'split') assert.ok(game.NUMS.every(n => n.visible)); }
          // Another opportunity never stacks a second move.
          assert.equal(game.startAttack(),false);
          let t = 0, hits = 0, impactAt = null, impactDrop = 0;
          const opacity = new Set();
          while(t < T+.5){
            if((response === 'escape' || response === 'pause') && t >= .3) G.tx = plan.escape;
            if((response === 'jump' || response === 'fastdrop') && Math.abs(t-(T-.29)) < dt/2+1e-9) game.jump();
            if(response === 'fastdrop' && Math.abs(t-(T-.1)) < dt/2+1e-9) game.duck();
            if(response === 'shield' && t === 0) G.shield = true;
            if(response === 'pause' && Math.abs(t-.5) < dt/2+1e-9){
              game.pause(); const left = G.attack.t;
              for(let i=0;i<30;i++) tick(game,dt);
              assert.equal(G.attack.t,left,'Pause freezes the countdown'); game.resume();
            }
            if(response === 'damage' && Math.abs(t-.4) < dt/2+1e-9){
              game.hit('soft'); assert.equal(G.attack,null,'Damage cancels the pending move'); assert.equal(G.balls.length,0); assert.equal(game.strip.visible,false);
              hits = -1; break;
            }
            if(['capture','restart','menu'].includes(response) && Math.abs(t-.4) < dt/2+1e-9){
              if(response === 'capture') game.caught(); else if(response === 'restart') game.startRun(12); else game.toMenu();
              assert.equal(G.attack,null); assert.equal(G.balls.length,0); assert.equal(game.strip.visible,false);
              assert.ok(game.NUMS.every(n => !n.visible));
              tick(game,dt); assert.equal(game.$('cue').hidden,true);
              hits = -1; break;
            }
            const had = !!G.attack, g = G.gap;
            tick(game,dt); t += dt;
            if(had && !G.attack && impactAt === null){ impactAt = t; impactDrop = g-G.gap; }
            if(hitsOf(G)) hits++;
            opacity.add(game.ringMat.opacity);
          }
          if(hits < 0) continue;
          assert.ok(Math.abs(impactAt-T) <= dt+1e-9,`impact on time at ${dt}`);
          const label = `${kind} at ${x}, ${response}, ${Math.round(1/dt)} steps/s`;
          // Gap recovery can add up to rec × dt on the impact step.
          const rec = game.DIFFS.black.rec*dt+1e-9;
          if(response === 'stay' || response === 'fastdrop'){ assert.equal(hits,1,label); assert.ok(Math.abs(impactDrop-drop[kind]) <= rec,label); }
          else if(response === 'shield'){ assert.equal(hits,0,label); assert.equal(G.shield,false,'The shield absorbs one impact'); assert.ok(impactDrop <= 0,label); }
          else { assert.equal(hits,0,label); assert.ok(impactDrop <= 0,label); }
          if(reduced && kind !== 'swipe') assert.equal(opacity.size,1,'Reduce Motion keeps markers steady');
          assert.equal(G.attack,null); assert.equal(G.balls.length,0); assert.equal(game.strip.visible,false);
        }
      }
    }
  }
  // Scheduling rules. Blue keeps single throws everywhere.
  S.diff = 'blue';
  const blue = [];
  for(let i=0;i<60;i++){ setup(-4.2+(i%5)*2.1,.1); G.dist = 600+i*40; if(game.startAttack()) blue.push(G.attack.kind); }
  assert.ok(blue.length > 40 && blue.every(k => k === 'ball'));
  // Black: a swipe when close (from the forest), a split from the canyon, then an ordinary throw after each.
  S.diff = 'black';
  // Hot wax makes the impacts harmless here, so the chase stays close.
  const resolve = () => { G.boost = 9; for(let i=0;i<120 && G.attack;i++) tick(game); Object.assign(G,{boost:0, gap:.2, mercy:0, stumbleT:0}); };
  setup(0,.2); G.dist = 600; assert.equal(game.startAttack(),true); assert.equal(G.attack.kind,'swipe');
  resolve();
  assert.equal(G.needOrdinary,true); assert.equal(G.swipeArmed,false);
  assert.equal(game.startAttack(),true); assert.equal(G.attack.kind,'ball','A special move is followed by an ordinary throw');
  resolve();
  assert.equal(game.startAttack(),true); assert.notEqual(G.attack.kind,'swipe','One swipe per close chase');
  resolve(); G.gap = .4; tick(game); assert.equal(G.swipeArmed,false);
  G.gap = .5; tick(game); assert.equal(G.swipeArmed,true,'Re-armed past 45%');
  setup(0,.2); G.dist = 300; game.startAttack(); assert.equal(G.attack.kind,'ball','No swipe on the summit');
  setup(0,.6); G.dist = 700; let splits = 0;
  for(let i=0;i<40;i++){ setup(0,.6); G.dist = 700; game.startAttack(); if(G.attack.kind === 'split') splits++; }
  assert.equal(splits,0,'No split before the canyon');
  for(let i=0;i<40;i++){ setup(0,.6); G.dist = 1200; game.startAttack(); if(G.attack.kind === 'split') splits++; }
  assert.ok(splits>5,'Splits from the canyon');
  // No new move during practice, stumble, protection, hot wax or a ramp.
  for(const block of [g => { g.stumbleT = .3; }, g => { g.mercy = .5; }, g => { g.boost = 1; }]){
    setup(0); block(G); assert.equal(game.startAttack(),false);
  }
  setup(0); game.addEnt('ramp',0,-20); assert.equal(game.startAttack(),false,'The ramp approach is protected');
  setup(0); G.launch = 'ramp'; G.jy = 1; G.vy = 3; assert.equal(game.startAttack(),false,'Ramp flight is protected');
  game.startPractice(); G.nextThrow = 0; for(let i=0;i<30;i++) tick(game); assert.equal(G.attack,null);
  // A move with no safe escape is skipped: walls on both sides of a narrow line.
  setup(0); for(const z of [-30,-38]) for(const x of [-3.6,3.6]) game.addEnt('wall',x,z,{widthScale:2.4});
  assert.equal(game.planAttack('ball'),null);
  // The scheduler retries a skipped opportunity shortly.
  G.nextThrow = G.time; tick(game); assert.ok(G.attack === null && G.nextThrow - G.time < .6);
  console.log('Yeti moves passed with Reduce Motion',reduced?'on':'off');
}

/* ---------- seeded course replay with a bot ---------- */
// The bot plays like a careful player: it follows the line of the next row, steers across only when the
// sweep is clear, jumps rocks, logs and skiers and tucks under banners in its way, rides marked ramps, and
// answers each yeti warning by holding its heading for the 0.3 s reaction time, then steering to the escape
// the game proved before showing the warning. Any damage is a failure with its seed, distance and context.
// The bot models the glide with the same step as the game it is playing.
const STEP = {h:1/60};
const ease = (rate,dt) => 1-(1-rate/60)**(dt*60);
const solid = e => !e.gone && !e.done && !['ramp','ice','flake','shield','wax'].includes(e.kind);
const depth = e => ({tree:.6, rock:.7, log:.5, gate:.4, skier:.5, cat:1.8, wall:.9, moose:.6, bear:.6}[e.kind]);
// When the bot jumps or tucks, in seconds before the obstacle arrives: as late as is safe, to keep steering.
// A 7.6 m/s jump is 0.45 m up (log) after 0.065 s, 0.6 m (rock) after 0.09 s and 1 m (skier) from 0.18 to 0.4 s;
// a tuck lasts 0.6 s.
const lead = e => ({log:.13, rock:.16, skier:.27, gate:.2}[e.kind]);
const width = e => ({tree:.55, rock:.7, log:1.5, gate:1.7, skier:.45, cat:1.45, wall:1, moose:1.05, bear:.95}[e.kind])*(e.widthScale || 1)+.25;
// Where the stepRun glide puts the rider t seconds from now while steering to tx.
function glideAt(game, tx, until){
  const {G} = game, cap = (6+.16*G.speed)*1.5*(G.stumbleT > 0 ? .5 : 1), h = STEP.h, air = G.jy > 0 || G.vy > 0;
  let px = G.x, vx = G.vx;
  for(let t=0; t<until; t+=h){ vx += (clamp((tx-px)*10,-cap,cap)-vx)*ease(air ? 10 : G.onIce ? 14 : 20,h); px += vx*h; }
  return px;
}
// What steering to tx (with the stepRun glide) runs into before the horizon (s): 0 nothing, 1 only rocks, logs,
// skiers or banners far enough ahead to jump or tuck in time, 2 anything else. horizon covers the next row only:
// the bot plans one row at a time, like the generator's reachable line.
// near lists the solids that can matter this step, as {ta, x, w, d, lead}: arrival time, centre, collision
// half width, depth window (s) and jump or tuck lead (undefined for trees, snowcats and rock faces).
function nearby(game, horizon){
  const {G} = game, v = Math.max(G.speed,1), out = [];
  for(const e of G.ents){
    if(!solid(e)) continue;
    const ta = -e.z/v;
    if(ta < -.1 || ta > horizon+.1) continue;
    if(e.kind === 'gate' && G.duckT > ta+.05 && G.jy === 0) continue;   // already tucked for it
    out.push({ta, x:e.x1 ?? e.x, w:width(e)+.08, d:depth(e)/v+STEP.h, lead:lead(e), tuck:e.kind === 'gate'});
  }
  return out;
}
function glideHits(game, tx, horizon, near, jumpAt = Infinity){
  const {G} = game, cap = (6+.16*G.speed)*1.5*(G.stumbleT > 0 ? .5 : 1), h = STEP.h;
  // Airborne riders steer at the air rate until they land; a planned jump at jumpAt adds 0.585 s of air.
  const land = G.jy > 0 || G.vy > 0 ? (G.vy+Math.sqrt(G.vy*G.vy+2*26*G.jy))/26 : 0;
  let px = G.x, vx = G.vx, firstJump = Infinity, actions = 0, tucks = 0, last = -1, lastTuck = null;
  for(let t=h; t<horizon; t+=h){
    const air = t < land || (t > jumpAt && t < jumpAt+.585);
    vx += (clamp((tx-px)*10,-cap,cap)-vx)*ease(air ? 10 : G.onIce ? 14 : 20,h); px += vx*h;
    for(const o of near){
      if(Math.abs(o.ta-t) > o.d || Math.abs(px-o.x) >= o.w) continue;
      // (lead has a step of slack: the bot acts on the first step inside it)
      if(o.lead === undefined || o.ta < land+o.lead-STEP.h*1.5) return 2;
      // One jump or tuck per stretch: a jump cannot also tuck, and a second jump needs the first to land.
      if(Math.abs(o.ta-last) > .05 || o.tuck !== lastTuck){ actions++; last = o.ta; lastTuck = o.tuck; if(o.tuck) tucks++; }
      if(actions > 1 && !(tucks === actions)) return 2;
      firstJump = Math.min(firstJump,Math.max(0,o.ta-o.lead));
    }
  }
  if(firstJump === Infinity) return 0;
  // Check the route again with the jump or tuck in it (a tuck does not slow steering, so this is cautious).
  return jumpAt === Infinity ? Math.max(1,glideHits(game,tx,horizon,near,firstJump)) : 1;
}
// Ride one seeded course. trace = [from, to] prints every step in that stretch.
function replayOne(game, diff, seed, to, stats, trace, dt = 1/60){
  const {G,S} = game, failures = [];
  S.diff = diff; STEP.h = dt;
  game.startRun(seed);
  stats.runs++;
  const close = seed % 3 === 0;   // every third run rides close to the yeti, so swipes happen
  let held = null, holdUntil = 0, lastAttack = null, wasIce = false;
  const inputs = [];
  for(let i=0; i<160000 && G.state === 'run' && G.dist < to; i++){
    if(close) G.gap = Math.floor(G.dist/300) % 2 ? .6 : .2;
    const A = G.attack;
    if(A && A !== lastAttack){ lastAttack = A; held = G.tx; stats.attacks[A.kind]++; }
    if(!A && lastAttack){ holdUntil = G.time + .05; lastAttack = null; }
    if(A){
      G.tx = A.T-A.t < .3 ? held : A.escape;
    } else if(G.time < holdUntil){
      // hold the escape through the recovery
    } else {
      // Head for the next row's line unless the glide there would run into something that cannot be
      // jumped or tucked; then keep the current heading, or hold position.
      const upcoming = G.rowLog.find(r => r.course > G.dist+.5);
      // Candidates: the line, the current heading, holding, and every lane. Take the line if nothing is in the
      // way, else the clear candidate nearest the line, else the line with a jump or tuck, else the least bad.
      const line = upcoming ? upcoming.px : G.tx;
      const options = [line, G.tx, G.x, -4.2, -2.1, 0, 2.1, 4.2];
      const horizon = upcoming ? clamp((upcoming.course+2.5-G.dist)/Math.max(G.speed,1),.25,1) : 1;
      const near = nearby(game,horizon), seen = new Map();
      const cost = options.map(x => seen.get(x) ?? (seen.set(x,glideHits(game,x,horizon,near)), seen.get(x)));
      const best = c => options.filter((x,i) => cost[i] === c).sort((a,b) => Math.abs(a-line)-Math.abs(b-line))[0];
      G.tx = cost[0] === 0 ? line : best(0) ?? (cost[0] === 1 ? line : best(1) ?? G.tx);   // nothing is clear: commit to the current heading
      if(trace && G.dist >= trace[0] && G.dist <= trace[1]) console.log('  options',options.map(x => x.toFixed(2)).join(' '),'cost',cost.join(' '));
    }
    // Jump or tuck for whatever lies on the rider's own line. While answering a warning the escape route
    // is already clear, so the bot only steers.
    const grounded = G.jy === 0 && G.vy === 0, dodging = !!G.attack || G.time < holdUntil;
    for(const e of G.ents){
      if(dodging || !solid(e) || e.z > 0) continue;
      const ta = -e.z/Math.max(G.speed,1);
      if(ta > .45) continue;
      const ex = e.x1 ?? e.x, xAt = glideAt(game,G.tx,ta);
      if(Math.abs(xAt-ex) >= width(e)+.08) continue;   // the same margin as glideHits
      if(['rock','log','skier'].includes(e.kind) && grounded && ta <= lead(e)){ game.jump(); inputs.push(`jump@${G.dist.toFixed(1)}`); break; }
      if(e.kind === 'gate' && G.duckT <= 0 && grounded && ta <= lead(e)){ game.duck(); inputs.push(`tuck@${G.dist.toFixed(1)}`); break; }
    }
    const doneBefore = new Set(G.ents.filter(e => e.done && e.kind !== 'ramp'));
    const attack = G.attack && G.attack.kind;
    if(trace && G.dist >= trace[0] && G.dist <= trace[1]){
      const near = G.ents.filter(e => solid(e) && e.z > -30 && e.z < 3).map(e => `${e.kind}(${e.x.toFixed(2)},${e.z.toFixed(1)})`).join(' ');
      console.log(`${G.dist.toFixed(1)} x ${G.x.toFixed(2)} tx ${G.tx.toFixed(2)} vx ${G.vx.toFixed(1)} jy ${G.jy.toFixed(2)} v ${G.speed.toFixed(1)}`+
        `${G.attack ? ` [${G.attack.kind} ${G.attack.t.toFixed(2)} at ${G.attack.xs.map(x => x.toFixed(1))} esc ${G.attack.escape}]` : ''} | ${near}`);
    }
    game.step(dt);
    stats.steps++;
    if(G.onIce && !wasIce) stats.ice++;
    wasIce = G.onIce;
    if(hitsOf(G) || G.mercy === .7){
      const by = G.ents.filter(e => e.done && !doneBefore.has(e) && e.kind !== 'ramp').map(e => `${e.kind}@${e.x.toFixed(2)}`);
      const row = G.rowLog.find(r => Math.abs(r.course-G.dist) < 3);
      failures.push({diff, seed, hz:Math.round(1/dt), dist:+G.dist.toFixed(1), x:+G.x.toFixed(2), by:by.join(' ') || (attack ? `yeti ${attack}` : '?'),
        row:row ? row.template : '-', section:game.sectionAt(G.dist), inputs:inputs.slice(-3).join(' ')});
      if(G.state === 'run') G.gap = Math.max(G.gap,.6);
    }
  }
  if(G.dist < to) failures.push({diff, seed, dist:+G.dist.toFixed(1), by:`stopped (${G.state})`});
  return failures;
}
function replay(seeds, to, dt = 1/60){
  const failures = [], stats = {runs:0, steps:0, attacks:{ball:0,split:0,swipe:0}, ice:0};
  const game = load({});
  game.S.muted = true;
  game.thermal(2);
  for(const diff of RATINGS.filter(d => !PART || d === PART)) for(let seed=1; seed<=seeds; seed++) failures.push(...replayOne(game,diff,seed,to,stats,null,dt));
  return {failures, stats};
}
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));

// node tests/mountain.cjs trace <rating> <seed> <from m> <to m> [steps/s] prints one replay step by step.
if(process.argv[2] === 'trace'){
  const [,,,diff,seed,from,until,hz] = process.argv, game = load({});
  game.S.muted = true;
  const stats = {runs:0, steps:0, attacks:{ball:0,split:0,swipe:0}, ice:0};
  console.log(replayOne(game,diff,Number(seed),Number(until)+5,stats,[Number(from),Number(until)],1/(Number(hz) || 60)));
  process.exit(0);
}
if(PART && PART !== 'rules' && !RATINGS.includes(PART)) throw new Error(`Unknown part ${PART}`);
if(!PART || PART === 'rules'){
  for(const reduced of [false,true]) sections(reduced);
  terrain();
  for(const reduced of [false,true]) moves(reduced);
}
let failed = [];
const passes = PART === 'rules' ? [] : HZ ? [[1/HZ, SEEDS]] : [[1/60, SEEDS], [1/30, Math.ceil(SEEDS/5)], [1/120, Math.ceil(SEEDS/5)]];
for(const [dt, seeds] of passes){
  const started = Date.now();
  const {failures, stats} = replay(seeds, TO, dt);
  console.log(`Replayed ${stats.runs} courses (${seeds} seeds per rating) to ${TO} m at ${Math.round(1/dt)} steps/s in ${((Date.now()-started)/1000).toFixed(1)} s:`,
    `${stats.steps.toLocaleString()} steps, moves ${JSON.stringify(stats.attacks)}, ice strips ridden ${stats.ice}, ${failures.length} failures`);
  failed = failed.concat(failures);
}
if(failed.length){
  console.error(`${failed.length} cases without a clean escape:`);
  for(const f of failed.slice(0,40)) console.error(' ',JSON.stringify(f));
  process.exit(1);
}
console.log('Mountain checks passed');
