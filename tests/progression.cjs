// Run with node tests/progression.cjs. Phase 3 checks: save migration, run settlement, unlocks,
// trick combos and practice isolation, with Reduce Motion off and on. See tests/harness.cjs for the stubs.
const assert = require('node:assert/strict');
const {THREE, load, memoryStorage, nativeBridge} = require('./harness.cjs');

const KEY = 'fall-line-yeti.v2', OLD_KEY = 'fall-line-yeti.v1';

async function suite(reduced){
  const fresh = (opts = {}) => {
    const storage = opts.storage || memoryStorage();
    const game = load({reduced, storage, ...opts});
    return {game, storage};
  };
  const tick = (game, dt = 1/60) => {
    game.step(dt); game.render();
    if(game.G.state === 'run' || game.G.state === 'caught') game.updateHud();
  };
  const stored = storage => JSON.parse(storage.getItem(KEY));

  /* ---------- save migration ---------- */
  {
    // A new profile starts on Blue with an empty wallet and sees the practice offer.
    const {game} = fresh();
    assert.equal(game.S.diff,'blue');
    assert.equal(game.S.wallet,0);
    assert.deepEqual([...game.S.owned],[]);
    assert.equal(game.S.tutorialSeen,false);
  }
  {
    // v1 saves keep their names, outfits, mute, difficulty and scores, and never get a balance from a score.
    const v1 = {rider:{name:'Ana',jacket:'#3fb6b0',board:'#6e5bc9'}, yeti:{name:'Bo',acc:'horns'}, diff:'double', best:{blue:900,black:400,double:12345}, muted:true};
    const {game} = fresh({storage:memoryStorage({[OLD_KEY]:JSON.stringify(v1)})});
    const {S} = game;
    assert.equal(S.rider.name,'Ana'); assert.equal(S.rider.jacket,'#3fb6b0'); assert.equal(S.yeti.acc,'horns');
    assert.equal(S.diff,'double'); assert.equal(S.best.double,12345); assert.equal(S.muted,true);
    assert.equal(S.wallet,0,'Old saves start with zero banked flakes');
    assert.equal(S.tutorialSeen,true,'Returning players skip the practice offer');
  }
  {
    // Wallet must be a nonnegative integer; owned is deduplicated and limited to known items;
    // a locked item that is equipped without being owned falls back to the default.
    const bad = [-5, 3.5, '40', NaN, null, 1e300];
    for(const wallet of bad){
      const {game} = fresh({saved:{wallet}});
      assert.equal(game.S.wallet,0,`wallet ${wallet} should load as 0`);
    }
    const {game} = fresh({saved:{wallet:33, owned:['switchback','switchback','madeUp',7,'summitCrown'],
      rider:{boardStyle:'aurora', headgear:'summit'}, yeti:{acc:'crown'}, tutorialSeen:false}});
    const {S} = game;
    assert.equal(S.wallet,33);
    assert.deepEqual([...S.owned],['switchback','summitCrown']);
    assert.equal(S.rider.boardStyle,'solid','Unowned board graphic falls back');
    assert.equal(S.rider.headgear,'helmet','Unowned headgear falls back');
    assert.equal(S.yeti.acc,'crown','Owned headwear stays equipped');
    assert.equal(S.tutorialSeen,false);
  }

  /* ---------- combos and the example run ---------- */
  // A quiet run: no random rows, snowballs or power-ups, so each check controls the slope.
  function quietRun(game){
    game.startRun();
    game.clearEnts();
    Object.assign(game.G,{rowGap:Infinity, nextThrow:Infinity, nextPower:Infinity, nextRamp:Infinity, mile:Infinity});
  }
  function land(game){
    for(let i=0;i<120 && (game.G.jy>0 || game.G.vy>0);i++) tick(game);
    assert.equal(game.G.jy,0);
  }
  // Ride a centered ramp. trick is 'grab', 'spin', 'none' or 'early' (a trick cut short by the landing).
  function rampJump(game, trick){
    const {G} = game;
    Object.assign(G,{x:0, tx:0, mercy:0});
    const ramp = game.addEnt('ramp',0,-6);
    for(let i=0;i<60 && !ramp.done;i++) tick(game);
    assert.ok(G.jy>0 && G.launch==='ramp','Rider should launch from the ramp');
    if(trick === 'early'){
      for(let i=0;i<120 && (G.jy>.15 || G.vy>0);i++) tick(game);
      assert.equal(game.startTrick('spin',1),true);
    } else if(trick !== 'none') assert.equal(game.startTrick(trick,1),true);
    land(game);
  }
  {
    const {game, storage} = fresh();
    const {G,S} = game;
    quietRun(game);
    rampJump(game,'grab'); assert.equal(G.chain,1); assert.equal(G.bonus,0);
    rampJump(game,'spin'); assert.equal(G.chain,2); assert.equal(G.bonus,30);
    rampJump(game,'grab'); assert.equal(G.chain,3); assert.equal(G.bonus,70);
    assert.equal(G.flakes,7);
    // 18 trail flakes picked up on the way.
    for(let i=0;i<18;i++){
      const flake = game.addEnt('flake',G.x,-1);
      for(let j=0;j<10 && !flake.gone;j++) tick(game);
      assert.ok(flake.gone);
    }
    assert.equal(G.flakes,25);
    G.dist = 500.6;
    game.pause();
    assert.equal(game.$('bQuit').textContent,'End run');
    game.$('bQuit').click();
    await new Promise(setImmediate);
    assert.equal(G.state,'over');
    assert.equal(G.result.score,820,'The example run scores exactly 820');
    assert.equal(game.$('oTitle').textContent,'Run ended.');
    assert.equal(game.$('oScore').textContent,'820');
    assert.equal(game.$('oBonus').textContent,'70');
    assert.equal(S.wallet,25);
    assert.equal(S.best.blue,820);
    assert.equal(stored(storage).wallet,25,'Settlement is saved');
    // Settlement happens once, however the finish is reached again.
    assert.equal(game.settleRun(true),null);
    game.caught(); game.endRun();
    assert.equal(S.wallet,25,'The same finish cannot pay twice');
    // Results link Customize to the first affordable item.
    assert.equal(game.$('bOverCustom').textContent,'Unlock Switchback');
    game.$('bOverCustom').click();
    assert.equal(G.state,'custom');
    assert.equal(game.preview.id,'switchback');
    assert.equal(await game.buy(),true);
    assert.equal(S.wallet,5,'Buying Switchback from zero leaves 5 flakes');
    assert.equal(S.rider.boardStyle,'switchback');
    // A relaunch shows the right balance and rides with the board.
    const again = load({reduced, storage});
    assert.equal(again.S.wallet,5);
    assert.equal(again.S.rider.boardStyle,'switchback');
    assert.ok(again.S.owned.includes('switchback'));
    again.startRun();
    let art = 0; again.rider.userData.deck.traverse(o => { if(o !== again.rider.userData.deck) art++; });
    assert.ok(art>0,'The board graphic rides with the deck');
  }
  {
    // The 3× cap: later ramp tricks keep earning 3×.
    const {game} = fresh();
    const {G} = game;
    quietRun(game);
    for(const t of ['grab','grab','grab','grab','spin']) rampJump(game,t);
    assert.equal(G.bonus,0+20+40+40+60);
    assert.equal(G.chain,5);
    assert.equal(G.flakes,2*4+3,'The multiplier never changes flake payouts');
    tick(game);
    assert.equal(game.$('hCombo').textContent,'3× combo');
    assert.equal(game.$('hCombo').hidden,false);
  }
  {
    // What breaks the chain, and what keeps it.
    const {game} = fresh();
    const {G} = game;
    const primed = () => { quietRun(game); rampJump(game,'grab'); assert.equal(G.chain,1); };

    primed(); rampJump(game,'none'); assert.equal(G.chain,0,'Ramp landing without a trick breaks the chain');
    primed(); rampJump(game,'early'); assert.equal(G.chain,0,'A failed trick breaks the chain');
    primed();
    Object.assign(G,{x:2.1, tx:2.1});
    const missed = game.addEnt('ramp',0,-6);
    for(let i=0;i<60 && !missed.done;i++) tick(game);
    assert.equal(G.chain,0,'A missed ramp breaks the chain');

    primed();
    { const r = game.addEnt('ramp',0,-6); for(let i=0;i<60 && !r.done;i++) tick(game); }
    game.startTrick('grab'); game.duck(); land(game);
    assert.equal(G.chain,0,'A fast-drop breaks the chain');

    primed(); G.mercy = 0; game.hit('soft'); assert.equal(G.chain,0,'A damaging hit breaks the chain');
    primed(); G.mercy = 0; G.shield = true; game.hit('soft'); assert.equal(G.chain,1,'A shield prevents the reset');
    primed(); G.mercy = 0; G.boost = 2; game.hit('hard'); assert.equal(G.chain,1,'Hot wax prevents the reset');

    // Steering, tucks, clean manual jumps and successful manual tricks keep the chain without advancing it.
    primed();
    G.tx = -2.1; for(let i=0;i<20;i++) tick(game);
    game.duck(); for(let i=0;i<40;i++) tick(game);
    game.jump(); land(game);
    assert.equal(G.chain,1);
    game.jump(); tick(game);
    for(let i=0;i<4;i++) tick(game);
    // A manual jump is too short for a 360 but long enough for a grab.
    assert.equal(game.startTrick('grab'),true);
    land(game);
    assert.equal(G.chain,1,'A successful manual trick keeps the chain');
    assert.equal(G.bonus,0,'Manual tricks earn no combo bonus');
    game.jump(); for(let i=0;i<50 && (G.jy>.3 || G.vy>0);i++) tick(game);
    game.startTrick('spin'); land(game);
    assert.equal(G.chain,0,'A failed manual trick breaks the chain');

    // Pause freezes progress; a new run starts at zero.
    primed();
    const r = game.addEnt('ramp',0,-6); for(let i=0;i<60 && !r.done;i++) tick(game);
    game.startTrick('grab');
    game.pause(); const t = G.trick.elapsed; for(let i=0;i<10;i++) tick(game); assert.equal(G.trick.elapsed,t);
    game.resume(); land(game); assert.equal(G.chain,2);
    game.startRun(); assert.equal(G.chain,0); assert.equal(G.bonus,0);
  }
  {
    // Pause and background never credit a run; capture pays exactly once.
    const {game} = fresh();
    const {G,S} = game;
    quietRun(game);
    G.flakes = 9; G.dist = 120;
    game.pause(); tick(game); game.resume(); game.pause(); game.resume();
    assert.equal(S.wallet,0);
    game.caught();
    await new Promise(setImmediate);
    assert.equal(S.wallet,9);
    for(let i=0;i<120 && G.state==='caught';i++) tick(game);
    assert.equal(G.state,'over');
    assert.equal(game.$('oTitle').textContent,'Caught.');
    assert.equal(S.wallet,9,'Finishing the capture animation does not pay again');
    assert.equal(game.$('bOverCustom').textContent,'Customize');
    assert.equal(game.$('oNext').textContent,'11 more flakes for Switchback.');
  }

  /* ---------- unlocks ---------- */
  {
    const {game, storage} = fresh({saved:{wallet:44, owned:[], tutorialSeen:true}});
    const {S,G} = game;
    game.openCustom(null);
    const beanie = game.ITEM.summitBeanie;
    const before = {...S.rider};
    // A locked option previews on the model and shows the shortfall.
    game.custom('rider');
    const chip = game.$('opt-rider-headgear-3');
    assert.match(chip.getAttribute('aria-label'),/Summit beanie, 45 flakes, locked/);
    chip.click();
    assert.equal(game.preview.id,'summitBeanie');
    assert.equal(S.rider.headgear,before.headgear,'Previewing does not equip');
    assert.equal(game.$('bBuy').textContent,'1 more flake');
    assert.equal(game.$('bBuy').disabled,true);
    assert.equal(await game.buy(),false,'Insufficient funds');
    assert.equal(S.wallet,44);
    // Dismissing restores the equipped look.
    game.$('bBuyCancel').click();
    assert.equal(game.preview,null);
    // Locked choices are never drawn by Randomize, and Reset keeps unlocks and flakes.
    for(let i=0;i<40;i++){ game.$('bRandom').click(); assert.ok(!['summit'].includes(S.rider.headgear) && !['switchback','aurora'].includes(S.rider.boardStyle) && S.rider.extra!=='patrol'); }
    // Exact price.
    S.wallet = 45;
    game.previewItem(beanie);
    assert.equal(game.$('bBuy').disabled,false);
    assert.equal(game.$('bBuy').textContent,'Unlock & equip');
    assert.equal(await game.buy(),true);
    assert.equal(S.wallet,0);
    assert.equal(S.rider.headgear,'summit');
    assert.deepEqual(stored(storage).owned,['summitBeanie']);
    assert.equal(stored(storage).wallet,0);
    assert.equal(stored(storage).rider.headgear,'summit');
    assert.match(game.$('opt-rider-headgear-3').getAttribute('aria-label'),/owned/);
    game.$('bReset').click();
    assert.equal(S.rider.headgear,'beanie');
    assert.ok(S.owned.includes('summitBeanie'),'Reset keeps unlocks');
    // Owned items equip freely.
    game.$('opt-rider-headgear-3').click();
    assert.equal(S.rider.headgear,'summit');
    assert.equal(S.wallet,0);
    // Randomize can draw owned items.
    let drew = false;
    for(let i=0;i<80 && !drew;i++){ game.$('bRandom').click(); drew = S.rider.headgear === 'summit'; }
    assert.ok(drew);
    // Failed save: nothing changes and the player can retry.
    S.wallet = 200;
    const extra = S.rider.extra;
    game.previewItem(game.ITEM.patrolPack);
    storage.failing = true;
    assert.equal(await game.buy(),false);
    assert.equal(S.wallet,200); assert.ok(!S.owned.includes('patrolPack')); assert.equal(S.rider.extra,extra);
    assert.equal(game.$('buyErr').hidden,false);
    assert.equal(game.$('bBuy').textContent,'Try again');
    storage.failing = false;
    assert.equal(await game.buy(),true);
    assert.equal(S.wallet,80); assert.equal(S.rider.extra,'patrol');
    game.toMenu();
    assert.equal(G.state,'menu');
  }
  {
    // In the iOS app: wait for the shell's acknowledgment, ignore repeat taps, and roll back on a failed or missing reply.
    const native = nativeBridge();
    const {game} = fresh({native, saved:{wallet:100, tutorialSeen:true}});
    const {S} = game;
    const FLY = game.window.FLY;
    game.previewItem(game.ITEM.glacierGoggles);
    const pending = game.buy();
    assert.equal(game.$('bBuy').disabled,true,'Disabled while saving');
    assert.equal(await game.buy(),false,'A repeat tap does nothing');
    game.$('bBuy').click();
    const sent = native.saves();
    assert.equal(sent.length,1);
    const json = JSON.parse(sent[0].json);
    assert.equal(json.wallet,25); assert.deepEqual(json.owned,['glacierGoggles']); assert.equal(json.yeti.acc,'goggles');
    FLY.saved(sent[0].id,true);
    assert.equal(await pending,true);
    assert.equal(S.wallet,25,'Charged once');
    FLY.saved(sent[0].id,true);
    assert.equal(S.wallet,25);

    S.wallet = 300;
    game.previewItem(game.ITEM.summitCrown);
    const refused = game.buy();
    const last = native.saves().at(-1);
    FLY.saved(last.id,false);
    assert.equal(await refused,false);
    assert.equal(S.wallet,300); assert.equal(S.yeti.acc,'goggles');

    game.previewItem(game.ITEM.summitCrown);
    const silent = game.buy();
    game.flushTimers();
    assert.equal(await silent,false,'No acknowledgment counts as a failure');
    assert.equal(S.wallet,300);
  }

  /* ---------- practice ---------- */
  // Drive the lesson like a player: follow the flakes, hop the log, tuck the gate, and answer each hold.
  function ridePractice(game){
    const {G} = game;
    const done = new Set();
    for(let i=0;i<4000 && G.hold!=='done';i++){
      assert.notEqual(G.hold,'miss',`Missed lesson step ${G.lesson && G.lesson.missed}`);
      if(G.hold==='grab') game.jump();
      else if(G.hold==='spin') game.startTrick('spin',1);
      if(!G.lesson.guided && G.launch==='ramp' && !G.trickUsed) game.startTrick(G.lesson.step===3 ? 'grab' : 'spin',1);
      const flake = G.ents.filter(e => e.kind==='flake' && e.z<0).sort((a,b) => b.z-a.z)[0];
      G.tx = flake && G.dist<90 ? flake.x : 0;
      for(const e of G.ents){
        if(e.kind==='log' && !done.has(e) && e.z>-G.speed*.26){ done.add(e); game.jump(); }
        if(e.kind==='gate' && !done.has(e) && e.z>-G.speed*.1){ done.add(e); game.duck(); }
      }
      tick(game, 1/30);
    }
    assert.equal(G.hold,'done');
  }
  {
    const {game, storage} = fresh();
    const {G,S} = game;
    const best = {...S.best};
    // The first Drop in offers the lesson; the selected difficulty is kept.
    game.$('rate-double').click();
    game.$('bPlay').click();
    assert.equal(game.$('menuOffer').hidden,false);
    assert.equal(G.state,'menu');
    game.$('bLearn').click();
    assert.ok(G.practice && G.lesson.guided && G.lesson.auto);
    tick(game);
    assert.equal(game.$('bSkip').hidden,false,'Skip stays available');
    assert.equal(game.$('gapBox').hidden,true);
    assert.equal(game.$('cue').textContent,'Slide to follow the flakes.');
    assert.equal(G.ents.filter(e => e.kind==='flake').length,10);

    // Holds freeze the run and accept only the requested gesture.
    let sawHold = false;
    const realJump = game.jump;
    ridePractice({...game, G, jump(){ if(G.hold==='grab'){ sawHold = true; const d = G.dist, y = G.jy; tick(game); tick(game);
      assert.equal(G.dist,d,'A teaching hold freezes the run'); assert.equal(G.jy,y);
      assert.equal(game.startTrick('spin',1),false,'The grab hold ignores a spin'); game.duck(); assert.ok(G.jy>0,'and a fast-drop'); }
      realJump(); }});
    assert.ok(sawHold);
    assert.ok(G.flakes>=8+2+3,'Flakes, a grab and a 360 were collected');
    assert.equal(G.lesson.best.kind,'spin');
    assert.equal(G.lesson.best.bonus,30,'The second ramp earns 2×');
    assert.match(game.$('lessonText').textContent,/Best trick: 360 with a \+30 combo bonus/);
    assert.equal(game.$('lesson').hidden,false);
    assert.equal(S.tutorialSeen,true,'Completing dismisses the offer');
    assert.equal(S.wallet,0,'Practice flakes stay in practice');
    assert.deepEqual({...S.best},best,'Practice never changes best scores');
    assert.equal(S.diff,'double','Practice keeps the chosen difficulty');
    assert.equal(stored(storage).wallet,0);
    // Practice again runs at full speed without holds, and pausing it is harmless.
    game.$('bLessonB').click();
    assert.ok(G.practice && !G.lesson.guided);
    for(let i=0;i<30;i++) tick(game, 1/30);
    assert.ok(Math.abs(G.speed-20)<.01,'Practice rides at 20 m/s');
    game.pause(); assert.equal(game.$('bQuit').textContent,'End practice'); game.resume();
    ridePractice(game);
    // Start run clears every practice entity, counter and input.
    game.$('bLessonA').click();
    assert.equal(G.state,'run');
    assert.ok(!G.practice && !G.lesson && !G.hold);
    assert.equal(G.ents.length,0); assert.equal(G.flakes,0); assert.equal(G.chain,0); assert.equal(G.bonus,0);
    assert.equal(G.runDiff,'double');
    tick(game);
    assert.equal(game.$('gapBox').hidden,false); assert.equal(game.$('bSkip').hidden,true); assert.equal(game.$('cue').hidden,true);
    G.dist = 50; G.flakes = 3; game.caught();
    await new Promise(setImmediate);
    assert.equal(S.wallet,3,'The real run pays');
    assert.equal(S.best.double,80);
  }
  {
    // A miss offers Try again or Continue. Try again rewinds to the step; Continue carries on.
    const {game} = fresh({saved:{tutorialSeen:true}});
    const {G} = game;
    game.$('bPractice').click();
    assert.ok(G.practice && !G.lesson.auto);
    for(let i=0;i<2000 && G.hold!=='miss';i++) tick(game, 1/30);
    assert.equal(G.hold,'miss','Riding into the log is a miss');
    assert.equal(G.lesson.missed,1);
    assert.equal(game.$('lessonTitle').textContent,'Missed that one');
    assert.equal(game.$('cue').hidden,true,'One message at a time');
    const d = G.dist; tick(game); assert.equal(G.dist,d);
    game.$('bLessonA').click();
    assert.equal(G.hold,null);
    assert.equal(G.dist,game.LESSON_STEPS[1].at);
    assert.ok(G.ents.some(e => e.kind==='log'),'The log is back');
    assert.equal(game.$('cue').textContent,'Flick up to jump.');
    for(let i=0;i<2000 && G.hold!=='miss';i++) tick(game, 1/30);
    game.$('bLessonB').click();
    assert.equal(G.hold,null);
    for(let i=0;i<200 && G.lesson.step<2;i++) tick(game, 1/30);
    assert.equal(G.lesson.step,2,'Continue moves on to the next step');
    // Interruptions pause the lesson; ending practice from the pause screen returns to the menu.
    game.pause(); assert.equal(G.state,'pause');
    game.$('bQuit').click();
    assert.equal(G.state,'menu'); assert.equal(G.practice,false);
    assert.equal(game.S.wallet,0);
  }
  {
    // Skip from the automatic offer starts the scored run; skip from the menu returns to the menu.
    const {game} = fresh();
    const {G,S} = game;
    game.$('bPlay').click(); game.$('bLearn').click();
    game.$('bSkip').click();
    assert.equal(S.tutorialSeen,true);
    assert.equal(G.state,'run'); assert.equal(G.practice,false);
    game.toMenu();
    game.$('bPlay').click();
    assert.equal(G.state,'run','After skipping, Drop in goes straight to a run');
    game.toMenu();
    game.$('bPractice').click(); game.$('bSkip').click();
    assert.equal(G.state,'menu');

    const second = fresh().game;
    second.$('bPlay').click(); second.$('bSkipRun').click();
    assert.equal(second.G.state,'run'); assert.equal(second.S.tutorialSeen,true);
  }
  // A failed settlement keeps the confirmed balance and can be retried without a second payout.
  for(const onDevice of [false,true]){
    const native = onDevice ? nativeBridge() : undefined;
    const {game, storage} = fresh({native, saved:{wallet:5}});
    quietRun(game);
    Object.assign(game.G,{dist:500,flakes:20});
    storage.failing = true;
    game.pause(); game.endRun();
    if(native) game.window.FLY.saved(native.saves().at(-1).id,false);
    await new Promise(setImmediate);
    assert.equal(game.G.result.saveState,'failed');
    assert.equal(game.S.wallet,5);
    assert.equal(game.S.best.blue,0);
    assert.equal(game.$('bRetrySave').hidden,false);
    assert.equal(game.$('bOverCustom').disabled,true);
    storage.failing = false;
    const pending = game.$('bRetrySave').click();
    game.$('bRetrySave').click();
    if(native){
      assert.equal(native.saves().length,2);
      game.window.FLY.saved(native.saves().at(-1).id,true);
    }
    await pending;
    assert.equal(game.S.wallet,25);
    assert.equal(game.S.best.blue,700);
    const saved = native ? JSON.parse(native.saves().at(-1).json) : stored(storage);
    assert.equal(saved.wallet,25);
    assert.equal(saved.best.blue,700);
  }
  {
    const {game} = fresh();
    game.startPractice();
    tick(game);
    const face = new THREE.Vector3(0,2.23,0).applyMatrix4(game.yeti.userData.bodyG.matrixWorld).project(game.camera);
    assert.ok(game.yeti.visible && Math.abs(face.x)<1 && Math.abs(face.y)<1);
    game.G.tx = 4.2;
    const until = check => {
      for(let n=0;n<3000 && !check();n++) tick(game);
      assert.ok(check());
    };
    until(()=>game.G.hold==='miss');
    assert.equal(game.G.lesson.missed,1);
    game.continueLesson();
    until(()=>game.G.hold==='miss');
    assert.equal(game.G.lesson.missed,2);
    game.startRun();
    assert.equal(game.addEnt('gate',0,-30).m.scale.x,1);
    assert.equal(game.addEnt('log',0,-60).m.scale.x,1);
    game.startPractice(false,false);
    until(()=>game.G.dist>=136); game.jump();
    until(()=>game.G.dist>=215); game.duck();
    until(()=>game.G.launchStep===3); game.startTrick('grab');
    until(()=>game.G.launchStep===4); game.startTrick('grab');
    until(()=>game.G.hold==='miss');
    assert.equal(game.G.bonus,20);
    game.retryStep();
    assert.equal(game.G.bonus,0);
    assert.equal(game.G.lesson.best.bonus,0);
    until(()=>game.G.launchStep===4); game.startTrick('spin');
    until(()=>game.G.hold==='done');
    assert.equal(game.G.bonus,30);
  }
  {
    const {game} = fresh();
    quietRun(game);
    const {G} = game;
    G.dist=420; G.nextRamp=500;
    game.spawnRow(-100,25);
    const ramp = G.ents.find(e=>e.kind==='ramp');
    assert.equal(ramp.section,'Pine Forest');
    game.render(); game.updateHud();
    assert.equal(game.$('hSection').textContent,'Alpine Summit');
    const summitFog = game.scene.fog.color.getHex();
    Object.assign(G,{dist:499.9,mile:500,chain:2,boost:2});
    game.jump(); tick(game);
    assert.equal(game.$('hSection').textContent,'Pine Forest');
    assert.equal(game.$('toast').textContent,'500 m · Pine Forest');
    assert.notEqual(game.scene.fog.color.getHex(),summitFog);
    assert.ok(G.jy>0 && G.boost>0 && G.chain===2 && !ramp.done);
    G.dist=999.8;
    game.caught();
    for(let i=0;i<90;i++) tick(game);
    assert.equal(G.state,'over');
    assert.equal(G.dist,999.8);
    assert.equal(game.$('hDist').textContent,'999');
    assert.equal(game.$('oDist').textContent,'999 m');
    assert.match(game.$('overDiff').textContent,/Pine Forest/);
    game.startPractice(); tick(game);
    assert.equal(game.scene.fog.color.getHex(),summitFog);
    assert.equal(game.$('hSection').hidden,true);
  }
  { // A save that wears the retired rock star opens in ordinary clothes, and keeps the guitar board, which is now free.
  const g = load({saved:{tutorialSeen:true, rider:{jacketStyle:'rockstar',headgear:'rocker',trail:'fire',boardStyle:'guitar',jacket:'#6e5bc9'}}, storage:memoryStorage()}), r = g.effective('rider');
  assert.deepEqual([r.jacketStyle,r.headgear,r.trail,r.boardStyle,r.jacket],['plain','helmet','none','guitar','#6e5bc9']);
}
console.log('Progression checks passed with Reduce Motion',reduced?'on':'off');
}

(async () => { for(const reduced of [false,true]) await suite(reduced); })().catch(err => { console.error(err); process.exit(1); });
