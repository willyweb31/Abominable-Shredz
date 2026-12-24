// Run with node tests/challenge.cjs. Checks yeti prints, the best-move line, and challenge links. See tests/harness.cjs for the stubs.
const assert = require('node:assert/strict');
const {load, memoryStorage} = require('./harness.cjs');
const tick = (game, dt = 1/60) => { game.step(dt); game.render(); };
const settle = () => new Promise(setImmediate);
const fresh = (opts = {}) => { const storage = memoryStorage(); return {game:load({storage, saved:{tutorialSeen:true}, ...opts}), storage}; };
const LINK = '?seed=42&rating=black&v=1&target=300';

// Rides the course's own second ramp on an otherwise empty slope, aiming at an offset from the print.
function jumpAt(game, {off = 0, trick, drop, dt = 1/60, speed}){
  const {G} = game; game.startRun(7);
  Object.assign(G,{nextThrow:Infinity, nextPower:Infinity, mile:Infinity, gap:1});
  let ramp = null, print = null;
  for(let i=0;i<120/dt && !print;i++){
    G.gap = 1; G.mercy = 1; G.nextThrow = Infinity; tick(game,dt);
    ramp = G.ents.find(e => e.kind === 'ramp' && G.print && Math.abs(e.z-G.print.rampZ) < 1); print = G.print;
  }
  assert.ok(ramp && print,'The second ramp has a print');
  assert.equal(Math.round(Math.abs(print.x-ramp.x)*10)/10,2.1,'one lane over');
  for(const e of [...G.ents]) if(e !== ramp){ e.m.visible = false; }
  G.ents = [ramp]; G.rowGap = Infinity; if(speed) G.speed = speed;
  while(G.launch !== 'ramp'){ G.x = G.tx = ramp.x; G.vx = 0; tick(game,dt); assert.ok(ramp.z < 10,'took the ramp'); }
  G.x = G.tx = print.x+off; G.vx = 0;
  if(trick) assert.ok(game.startTrick(trick,1));
  if(drop) game.duck();
  const z0 = G.bonus;
  for(let i=0;i<3/dt && G.jy > 0;i++){ G.x = G.tx = print.x+off; G.vx = 0; tick(game,dt); }
  return {print, z:print.z, gained:G.bonus-z0, course:G.dist};
}

async function main(reduced){
  {
    const {game} = fresh({reduced}), {G} = game;
    for(const dt of [1/30,1/60,1/120]) for(const diff of ['blue','black','double']){
      game.S.diff = diff;
      let r = jumpAt(game,{dt}); assert.equal(G.prints,1,`${diff} ${dt} landed ${r.z.toFixed(1)} m from its middle`); assert.equal(r.gained,25);
      assert.equal(G.best.label,'Yeti print');
      r = jumpAt(game,{dt,trick:'grab'}); assert.equal(G.prints,1,`${diff} ${dt} grab`); assert.equal(r.gained,50); assert.equal(G.best.label,'Grab onto a print');
      assert.equal(G.mimic > 0,!reduced);
      jumpAt(game,{dt,trick:'spin'}); assert.equal(G.prints,1,`${diff} ${dt} spin`);
    }
    // Close is not on it, a fast drop earns nothing, and neither costs anything.
    let r = jumpAt(game,{off:1}); assert.equal(G.prints,0); assert.equal(r.gained,0); assert.equal(G.printsSeen,1);
    r = jumpAt(game,{drop:true}); assert.equal(G.prints,0); assert.equal(r.gained,0);
    // A print is only paid once and is cleaned up.
    jumpAt(game,{}); for(let i=0;i<120;i++){ G.gap = 1; tick(game); } assert.equal(G.prints,1); assert.equal(G.print,null); assert.equal(game.printMark.visible,false);
    game.toMenu(); game.startPractice(false,false); for(let i=0;i<600;i++) tick(game); assert.equal(G.print,null);
  }
  {
    // Links hold only bounded numbers and known ratings.
    const {game} = fresh({reduced});
    assert.deepEqual({...game.readDare(LINK)},{seed:42,target:300,rating:'black',stale:false});
    for(const q of ['','?seed=42','?seed=42&rating=blue','?seed=x&rating=blue&v=1&target=5','?seed=42&rating=constructor&v=1&target=5','?seed=99999999999&rating=blue&v=1&target=5',
      '?seed=4294967296&rating=blue&v=1&target=5','?seed=42&rating=blue&v=1&target=0','?seed=42&rating=blue&v=1&target=<b>','?seed=42&rating=blue&v=1&target=100000']) assert.equal(game.readDare(q),null,q);
    assert.equal(game.readDare('?seed=1&rating=blue&v=9&target=5').stale,true);
  }
  {
    const {game,storage} = fresh({reduced,search:LINK}), {G,S} = game;
    assert.equal(game.$('menuDare').hidden,false); assert.equal(game.$('menuMain').hidden,true);
    const before = JSON.stringify([S.wallet,S.best,S.bestDist,S.goals,S.diff]), stored = JSON.stringify([...storage.data]);
    game.$('bDare').click(); assert.equal(G.seed,42); assert.equal(G.runDiff,'black'); assert.equal(S.diff,'blue');
    G.ents.length = 0; Object.assign(G,{dist:300.5, flakes:40, bonus:90, mile:1e9}); tick(game); assert.equal(G.dareWon,false);
    G.dist = 301.2; tick(game); assert.equal(G.dareWon,true);
    game.pause(); game.endRun(); await settle();
    assert.equal(G.result.saveState,'saved'); assert.match(game.$('oBest').textContent,/^Challenge beaten by \d+ m!$/);
    assert.equal(JSON.stringify([S.wallet,S.best,S.bestDist,S.goals,S.diff]),before,'A challenge changes no progress'); assert.equal(JSON.stringify([...storage.data]),stored);
    // Trying again keeps the same course. The menu ends the challenge and cleans the address.
    game.$('bAgain').click(); assert.equal(G.seed,42); assert.ok(G.dare);
    game.pause(); game.endRun(); await settle(); assert.match(game.$('oBest').textContent,/short of beating/);
    game.$('bOverMenu').click(); assert.equal(game.dare,null); assert.equal(game.window.history.replaced,'/web/'); assert.equal(game.$('menuMain').hidden,false);
    game.startRun(); assert.equal(G.dare,null); assert.equal(G.assisted,false); assert.equal(G.runDiff,'blue');
    // A normal run still saves.
    Object.assign(G,{dist:200, flakes:5}); game.pause(); game.endRun(); await settle(); assert.equal(S.wallet,JSON.parse(before)[0]+5+G.result.goals.pay); assert.equal(S.bestDist.blue,200);
  }
  {
    const sent = [], {game} = fresh({reduced,navigator:{share:async d => { sent.push(d); }}}), {G} = game;
    game.S.rider.name = 'Secret'; game.startRun(); Object.assign(G,{dist:812.6, prints:2, best:{label:'720',worth:1,at:300}}); game.pause(); game.endRun(); await settle();
    game.$('bShare').click(); await settle();
    assert.equal(sent.length,1); assert.match(sent[0].text,/Blue/); assert.match(sent[0].text,/812 m · 2 yeti prints · Best move: 720/); assert.ok(!/Secret/.test(JSON.stringify(sent)));
    // The link it sends is one the game accepts, for the same course.
    assert.deepEqual({...game.readDare(sent[0].url.slice(sent[0].url.indexOf('?')))},{seed:G.result.seed,target:812,rating:'blue',stale:false});
    assert.match(game.$('oMove').textContent,/^Best move: 720 at 300 m\./);
  }
  {
    // Cancelling the share sheet does nothing; with no sharing or clipboard the link is shown to copy.
    const copied = [], cancel = Object.assign(new Error('x'),{name:'AbortError'});
    for(const [navigator,check] of [[{share:async () => { throw cancel; }, clipboard:{writeText:async t => copied.push(t)}},g => { assert.equal(copied.length,0); assert.equal(g.$('oShare').textContent,''); }],
      [{clipboard:{writeText:async t => copied.push(t)}},g => { assert.equal(copied.length,1); assert.match(g.$('oShare').textContent,/copied/); }],
      [undefined,g => { assert.equal(g.$('shareLink').hidden,false); assert.match(g.$('shareLink').value,/seed=\d+&rating=blue&v=1&target=90/); }]]){
      const {game} = fresh({reduced,navigator}); game.startRun(); game.G.dist = 90.2; game.pause(); game.endRun(); await settle();
      assert.match(game.$('oMove').textContent,/marked ramp/);
      game.$('bShare').click(); await settle(); await settle(); check(game);
    }
  }
  console.log('Challenge checks passed with Reduce Motion',reduced ? 'on' : 'off');
}
(async () => { for(const reduced of [false,true]) await main(reduced); })().catch(e => { console.error(e); process.exit(1); });
