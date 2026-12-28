// Run with node tests/release.cjs. Phase 5 and 6 web checks: run registration and the single runFinished report,
// best distance versus best score, achievements, frame timing, and the First Chair Pack's ownership rules.
// The iOS side (StoreKit, Game Center) is simulated through the same bridge messages the shell sends.
const assert = require('node:assert/strict');
const {load, memoryStorage, nativeBridge} = require('./harness.cjs');

const flush = () => new Promise(r => setImmediate(r));
const tick = (game, dt = 1/60) => { game.step(dt); game.render(); if(game.G.state === 'run' || game.G.state === 'caught') game.updateHud(); };
// The state the iOS shell sends: a status about one product (or the whole store) and every product's price and ownership.
const shop = (status, products, active = Object.keys(products)[0]) => ({available:true, status, message:null, active, products});
const ofType = (native, type) => native.messages.filter(m => m.type === type);
// Acknowledge every outstanding save, as the shell does once UserDefaults stores it.
const ackAll = (game, native, ok = true) => { for(const m of native.saves()) game.window.FLY.saved(m.id, ok); };
function device(saved = {tutorialSeen:true}){
  const native = nativeBridge();
  const game = load({native, saved});
  return {game, native};
}
// Ride a quiet slope (no rows, throws or power-ups) to a distance, then settle by capture or by ending the run.
function quietRun(game){
  game.startRun();
  game.clearEnts();
  Object.assign(game.G,{rowGap:Infinity, nextThrow:Infinity, nextPower:Infinity, nextRamp:Infinity, nextGust:Infinity});
}

async function suite(){
  /* ---------- run registration and reporting ---------- */
  {
    const {game, native} = device();
    quietRun(game);
    const start = ofType(native,'runStarted').at(-1);
    assert.equal(start.mode,'scored'); assert.equal(start.rating,'blue'); assert.ok(start.runId);
    assert.equal(Object.keys(start).some(k => /name/i.test(k)), false, 'No names are sent');
    game.G.dist = 612.8; game.G.time = 31.25;
    game.caught();
    // Capture freezes playable distance: the catch animation moves scenery, not the result.
    for(let i=0;i<40;i++) tick(game);
    assert.equal(game.G.dist, 612.8);
    assert.equal(game.G.result.dist, 612);
    assert.equal(ofType(native,'runFinished').length, 0, 'Nothing is reported before the save is confirmed');
    ackAll(game, native); await flush();
    const done = ofType(native,'runFinished');
    assert.equal(done.length, 1);
    assert.deepEqual({...done[0], achievements:[...done[0].achievements]},
      {type:'runFinished', runId:start.runId, mode:'scored', rating:'blue', metres:612, seconds:31.25, achievements:[]});
    assert.equal(game.S.bestDist.blue, 612);
    // A duplicate settlement or a replayed acknowledgement never reports twice.
    game.settleRun(false); ackAll(game, native); await flush();
    assert.equal(ofType(native,'runFinished').length, 1);
  }
  {
    // Phase 5 example: 820 points at 500 m, then 700 points at 600 m. Score and distance records are separate.
    const {game, native} = device();
    quietRun(game); Object.assign(game.G,{dist:500.4, flakes:20, bonus:120});
    game.caught(); ackAll(game, native); await flush();
    assert.equal(game.G.result.score, 820);
    quietRun(game); Object.assign(game.G,{dist:600.2, flakes:10, bonus:0});
    game.caught(); ackAll(game, native); await flush();
    assert.equal(game.G.result.score, 700);
    assert.equal(game.S.best.blue, 820);
    assert.equal(game.S.bestDist.blue, 600);
    game.toMenu();
    assert.match(game.$('menuBest').textContent, /Best score 820 · 600 m/);
    assert.deepEqual(ofType(native,'runFinished').map(m => m.metres), [500, 600]);
  }
  {
    // A failed save reports nothing; the retry that succeeds reports once.
    const {game, native} = device();
    quietRun(game); game.G.dist = 300;
    game.pause(); game.endRun();
    ackAll(game, native, false); await flush();
    assert.equal(game.G.result.saveState, 'failed');
    assert.equal(ofType(native,'runFinished').length, 0);
    game.$('bRetrySave').click();
    game.window.FLY.saved(native.saves().at(-1).id, true); await flush();
    assert.equal(ofType(native,'runFinished').length, 1);
  }
  {
    // Practice registers as practice and never reports. A fixed-seed replay never registers or reports.
    const {game, native} = device();
    game.startPractice(false,true);
    assert.equal(ofType(native,'runStarted').at(-1).mode, 'practice');
    game.toMenu();
    const before = ofType(native,'runStarted').length;
    game.startRun(42);
    assert.equal(ofType(native,'runStarted').length, before, 'Replays are assisted');
    game.G.dist = 900; game.caught(); ackAll(game, native); await flush();
    assert.equal(ofType(native,'runFinished').length, 0);
  }

  /* ---------- achievements ---------- */
  {
    const {game, native} = device();
    quietRun(game);
    // Three ramp tricks in a row, a long clean descent, then a hit after 1,000 m.
    for(let i=0;i<3;i++){ game.G.launch = 'ramp'; game.G.trick = {kind:'grab', dir:1, elapsed:1}; game.finishTrick(); }
    game.G.dist = 1200; game.G.mercy = 0; game.hit('soft');
    game.G.dist = 2600; game.G.gap = .5;
    game.pause(); game.endRun(); ackAll(game, native); await flush();
    assert.deepEqual([...ofType(native,'runFinished')[0].achievements], ['firstTracks','hatTrick','afterDark','cleanLine']);
  }
  {
    // An early damaging hit rules out Clean Line; a shield or hot wax does not.
    const {game, native} = device();
    quietRun(game);
    game.G.shield = true; game.G.dist = 100; game.hit('soft');
    assert.equal(game.G.cleanTo, null, 'A shield absorbs without counting as damage');
    game.G.mercy = 0; game.G.dist = 400; game.hit('soft');
    game.G.dist = 1500; game.G.gap = .5;
    game.pause(); game.endRun(); ackAll(game, native); await flush();
    assert.deepEqual([...ofType(native,'runFinished')[0].achievements], []);
  }

  /* ---------- Game Center controls ---------- */
  {
    const {game} = device();
    assert.equal(game.$('bBoards').hidden, true, 'Hidden until Game Center is available');
    game.window.FLY.gameCenter({available:true, authenticated:false});
    assert.equal(game.$('bBoards').hidden, false);
    const browser = load({saved:{tutorialSeen:true}, storage:memoryStorage()});
    browser.window.FLY.gameCenter({available:true, authenticated:true});
    assert.equal(browser.$('bBoards').hidden, true, 'No native controls in a browser');
  }

  /* ---------- frame timing ---------- */
  {
    const {game} = device();
    quietRun(game);
    game.recordFrame(16.7);   // the first interval after a start or resume is discarded
    for(let i=0;i<99;i++) game.recordFrame(16.7);
    game.recordFrame(100);
    const f = game.frameStats();
    assert.equal(f.frames, 99+1);
    assert.equal(Math.round(f.worst), 100, 'A stall is measured at its real length, not the 34 ms step cap');
    assert.equal(f.slowPct, 1);
  }

  /* ---------- picture quality follows the device ---------- */
  {
    const {game} = device();
    for(let i=0;i<700;i++) game.keepPace(16.7);
    for(let i=0;i<5;i++) game.keepPace(900);   // a stall, such as switching tabs, says nothing about the device
    assert.equal(game.quality, 0, 'A smooth device keeps the full picture');
    for(let i=0;i<70;i++) game.keepPace(30);
    assert.equal(game.quality, 1); assert.equal(game.V.pr <= 1.6, true);
    for(let i=0;i<700;i++) game.keepPace(40);
    assert.equal(game.quality, 2, 'It stops at the last step');
  }

  /* ---------- First Chair Pack ---------- */
  {
    // A saved pack choice is kept while ownership loads but never shows without verified ownership.
    const saved = {tutorialSeen:true, rider:{boardStyle:'sunrise', jacketStyle:'racing'}, yeti:{acc:'pom'}, owned:['sunriseBoard','pomHat']};
    const {game, native} = device(saved);
    assert.equal(game.S.rider.boardStyle, 'sunrise', 'Preference kept');
    assert.deepEqual([...game.S.owned], [], 'Pack IDs never enter the flake-owned list');
    assert.equal(game.effective('rider').boardStyle, 'lines');
    assert.equal(game.effective('rider').jacketStyle, 'hoodie');
    assert.equal(game.effective('yeti').acc, 'none');
    assert.ok(!game.ITEMS.some(i => game.PACK.some(p => p.id === i.id)), 'No flake price for paid items');

    game.openCustom(null);
    assert.equal(ofType(native,'store').at(-1).action, 'refresh');
    assert.equal(game.$('bPackBuy-firstchair').disabled, true, 'No price shown before the store answers');
    // An unavailable product never shows an invented price, and restore stays reachable.
    game.window.FLY.store(shop('idle',{firstchair:{price:null, owned:false}}));
    assert.equal(game.$('bPackBuy-firstchair').disabled, true);
    assert.equal(game.$('bPackRestore').disabled, false);
    game.window.FLY.store(shop('idle',{firstchair:{price:'$1.99', owned:false}}));
    assert.match(game.$('bPackBuy-firstchair').textContent, /\$1\.99/);

    // Preview survives switching tabs and changes nothing saved.
    game.$('bPackPreview-firstchair').click();
    assert.equal(game.packPreview, 'firstchair');
    assert.equal(game.lookOf('rider').boardStyle, 'sunrise');
    game.$('tab-yeti').click();
    assert.equal(game.lookOf('yeti').acc, 'pom');
    const wallet = game.S.wallet;

    // One purchase flow: a second tap while purchasing sends nothing.
    game.$('bPackBuy-firstchair').click(); game.$('bPackBuy-firstchair').click();
    assert.equal(ofType(native,'store').filter(m => m.action === 'purchase').length, 1);
    game.window.FLY.store(shop('cancelled',{firstchair:{price:'$1.99', owned:false}}));
    assert.equal(game.effective('yeti').acc, 'none', 'Cancel grants nothing');
    game.window.FLY.store(shop('pending',{firstchair:{price:'$1.99', owned:false, pending:true}}));
    assert.equal(game.$('bPackBuy-firstchair').disabled, true);
    game.window.FLY.store(shop('purchased',{firstchair:{price:'$1.99', owned:true}}));
    game.window.FLY.store(shop('purchased',{firstchair:{price:'$1.99', owned:true}}));
    assert.equal(game.effective('yeti').acc, 'pom', 'The saved choice shows once ownership is verified');
    assert.equal(game.S.wallet, wallet, 'Wallet untouched');
    assert.deepEqual([...game.S.owned], []);
    game.$('bPackEquip-firstchair').click();
    assert.equal(game.S.rider.boardStyle, 'sunrise'); assert.equal(game.S.rider.jacketStyle, 'racing');
    // Mixing with free gear, then Reset, keeps ownership.
    game.$('bReset').click();
    assert.equal(game.STORE.products.firstchair.owned, true);

    // Revocation mid-run waits for a safe screen before the models change.
    game.$('bPackEquip-firstchair').click();
    game.toMenu(); quietRun(game);
    const riderModel = game.rider;
    game.window.FLY.store(shop('revoked',{firstchair:{price:'$1.99', owned:false}}));
    tick(game);
    assert.equal(game.rider, riderModel, 'No model swap during a descent');
    game.pause(); game.endRun();
    assert.notEqual(game.rider, riderModel);
    assert.equal(game.effective('rider').boardStyle, 'lines');
    assert.equal(game.S.rider.boardStyle, 'sunrise', 'The preference survives for a later restore');
  }
  {
    // Randomize never draws a paid piece without ownership; a browser sells nothing, so every pack is free there.
    const {game} = device();
    game.window.FLY.store(shop('idle',{firstchair:{price:'$1.99', owned:false}}));
    game.openCustom(null);
    for(let i=0;i<60;i++){ game.$('bRandom').click(); assert.notEqual(game.S.rider.boardStyle,'sunrise'); assert.notEqual(game.S.rider.jacketStyle,'racing'); }
    const browser = load({saved:{tutorialSeen:true}, storage:memoryStorage()});
    browser.openCustom(null);
    const chips = browser.$('fields').children.flatMap(f => f.children).flatMap(c => c.children || []);
    assert.ok(chips.some(c => /Racing stripes/.test(c.textContent)), 'Pack looks are listed in a browser');
    Object.assign(browser.S.rider,{pet:'husky', jacketStyle:'jacked'});
    assert.equal(browser.effective('rider').pet,'husky'); assert.equal(browser.effective('rider').jacketStyle,'jacked');
    assert.equal(browser.$('fields').children.some(f => f.id === 'shop'), false, 'No shop in a browser');
    // Every pack piece builds without errors.
    game.window.FLY.store(shop('purchased',{firstchair:{price:'$1.99', owned:true}}));
    const meshes = o => { let n = 0; o.traverse(() => n++); return n; };
    const plain = game.looks({boardStyle:'solid', jacketStyle:'plain', jacket:'#f1eef5'}, {acc:'none'});
    const [r0, y0] = [meshes(plain.rider), meshes(plain.yeti)];
    const fancy = game.looks({boardStyle:'sunrise', jacketStyle:'racing'}, {acc:'pom'});
    assert.ok(meshes(fancy.rider) > r0, 'Sunrise art and racing stripes add parts');
    assert.ok(meshes(fancy.yeti) > y0, 'The pom hat adds parts');
  }
  /* ---------- several packs ---------- */
  {
    const {game, native} = device(), price = {jacked:{price:'$1.99'}, husky:{price:'$0.99'}, firstchair:{price:'$1.99'}};
    const own = (...keys) => Object.fromEntries(Object.entries(price).map(([k,p]) => [k,{...p, owned:keys.includes(k)}]));
    const buys = () => ofType(native,'store').filter(m => m.action === 'purchase').map(m => m.product);
    // Every paid look belongs to exactly one pack, and none can be earned with flakes.
    const listed = Object.values(game.PACKS).flatMap(p => [...p.items]);
    assert.equal(new Set(listed).size, listed.length);
    assert.deepEqual([...game.PACK.map(i => i.id)].sort(), [...listed].sort(), 'Every pack piece is a real option');
    assert.ok(listed.every(id => !game.ITEM[id]));

    game.openCustom(null);
    game.window.FLY.store(shop('idle',own(),null));
    assert.match(game.$('bPackBuy-husky').textContent, /\$0\.99/);
    // Buying names its product, and blocks every other purchase until the shell answers.
    game.$('bPackBuy-jacked').click(); game.$('bPackBuy-husky').click(); game.$('bPackBuy-jacked').click();
    assert.deepEqual(buys(), ['jacked']);
    game.window.FLY.store(shop('purchased',own('jacked'),'jacked'));
    game.$('bPackEquip-jacked').click();
    assert.equal(game.effective('rider').jacketStyle, 'jacked'); assert.equal(game.effective('yeti').acc, 'sweat');
    // One pack never unlocks another.
    game.S.rider.pet = 'husky'; game.S.rider.boardStyle = 'sunrise';
    assert.equal(game.effective('rider').pet, 'none'); assert.equal(game.effective('rider').boardStyle, 'lines');
    game.$('bPackPreview-husky').click();
    assert.equal(game.lookOf('rider').pet, 'husky'); assert.ok(game.pet, 'The pet previews');
    // Waiting for approval holds that product only.
    game.window.FLY.store(shop('pending',{...own('jacked'), husky:{price:'$0.99', pending:true}},'husky'));
    assert.equal(game.$('bPackBuy-husky').disabled, true); assert.equal(game.$('bPackBuy-firstchair').disabled, false);
    // Malformed ownership never unlocks anything.
    for(const products of [null, 7, {husky:{owned:'true'}}, {husky:{owned:1}}, {huskies:{owned:true}}]){
      game.window.FLY.store({available:true, status:'idle', message:null, active:null, products});
      assert.equal(game.effective('rider').pet, 'none'); assert.equal(game.effective('rider').jacketStyle, 'hoodie');
    }
    game.window.FLY.store(shop('restored',own('jacked','husky'),null));
    assert.equal(game.$('shopStatus').textContent, 'Purchases restored.');
    assert.equal(game.effective('rider').pet, 'husky');
  }
  {
    // Bundles: one tap in a browser puts on the whole set, another takes it off, and the player's own colors survive.
    const {game} = {game:load({storage:memoryStorage(), saved:{tutorialSeen:true, rider:{jacket:'#6e5bc9'}}})};
    game.openCustom(null);
    for(const key of ['outlaw','rockstar','captain']){
      game.$('bundle-'+key).click();
      for(const i of game.PACK.filter(i => i.pack === key)) assert.equal(game.S[i.who][i.k],i.v);
      assert.notEqual(game.lookOf('rider').jacket,'#6e5bc9'); assert.equal(game.S.rider.jacket,'#6e5bc9');
    }
    game.$('bundle-captain').click();
    assert.equal(game.lookOf('rider').jacket,'#6e5bc9'); assert.equal(game.S.rider.jacketStyle,'hoodie'); assert.equal(game.S.rider.trail,'none');
    // Looks only: the same seed and inputs give the same run in every bundle, trails included.
    const ride = key => {
      const g = load({storage:memoryStorage(), saved:{tutorialSeen:true}}); g.openCustom(null); if(key) g.$('bundle-'+key).click();
      g.startRun(11); const {G} = g, log = [];
      for(let i=0;i<900 && G.state === 'run';i++){ G.tx = Math.sin(i/40)*3; if(i%130 === 40) g.jump(); if(i%130 === 55) g.startTrick('spin',1); g.step(1/60); g.render(); if(i%30 === 0) log.push([G.dist,G.x,G.gap,G.flakes,G.bonus].map(v => v.toFixed(6)).join()); }
      return log.join('|');
    };
    const plain = ride(null); for(const key of ['outlaw','rockstar','captain']) assert.equal(ride(key),plain,key);
  }
  {
    // A pet is company only: the same seed and inputs give the same run with and without one.
    const ride = pet => {
      const {game} = device(); game.window.FLY.store(shop('idle',{husky:{price:'$0.99', owned:true}},null));
      game.looks({pet},{}); assert.equal(!!game.pet, pet !== 'none');
      game.startRun(11); const {G} = game, log = [];
      for(let i=0;i<1500 && G.state === 'run';i++){
        if(i%90 === 0) G.tx = [0,2.1,-2.1,4.2,-4.2][(i/90)%5]; if(i%130 === 0) game.jump();
        G.gap = Math.max(G.gap,.5); tick(game);
        if(game.pet){ assert.ok([...game.pet.position.toArray(),game.pet.rotation.y].every(Number.isFinite)); assert.ok(Math.abs(game.pet.position.x) < 7 && game.pet.position.y >= 0); }
        log.push([G.dist,G.x,G.jy,G.gap,G.flakes,G.bonus,G.ents.length]);
      }
      return JSON.stringify(log);
    };
    assert.equal(ride('husky'), ride('none'));
  }
  console.log('Release checks passed');
}
suite().catch(e => { console.error(e); process.exit(1); });
