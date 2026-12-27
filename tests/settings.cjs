// Run with node tests/settings.cjs. Settings, accessibility options and the bundled policy pages.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {load, memoryStorage, nativeBridge} = require('./harness.cjs');
const ofType = (native, type) => native.messages.filter(m => m.type === type);

async function suite(){
  {
    // Old saves get the defaults, and malformed options never get in.
    const old = load({saved:{tutorialSeen:true}, native:nativeBridge()});
    assert.deepEqual({...old.S.opts}, {text:0, contrast:false, motion:false, pad:false, slow:false, haptics:true});
    const bad = load({saved:{tutorialSeen:true, opts:{text:99, contrast:'yes', motion:1, pad:null, extra:true}}, native:nativeBridge()});
    assert.deepEqual({...bad.S.opts}, {text:0, contrast:false, motion:false, pad:false, slow:false, haptics:true});
    for(const opts of [null, 7, 'x', []]) assert.equal(load({saved:{opts}, native:nativeBridge()}).S.opts.haptics, true);
  }
  {
    // Options are saved and come back.
    const storage = memoryStorage(), a = load({storage});
    a.flipOpt('contrast'); a.flipOpt('pad'); a.$('text-2').click();
    const b = load({storage});
    assert.equal(b.S.opts.contrast, true); assert.equal(b.S.opts.pad, true); assert.equal(b.S.opts.text, 2);
  }
  {
    // The home screen's sound button and the one in a run always agree, and the choice is saved. The harness starts muted.
    const storage = memoryStorage(), a = load({storage}), says = () => ['bHomeMute','bMute'].map(id => a.$(id).getAttribute('aria-pressed')).join();
    const kept = () => JSON.parse([...storage.data.values()].at(-1)).muted;
    a.$('bHomeMute').click(); assert.equal(a.S.muted,false); assert.equal(says(),'false,false'); assert.equal(kept(),false);
    assert.equal(a.$('bHomeMute').getAttribute('aria-label'),'Mute sound');
    a.$('bMute').click(); assert.equal(a.S.muted,true); assert.equal(says(),'true,true'); assert.equal(kept(),true);
  }
  {
    // Reduce motion: either the system setting or the game's own turns it on, and turning off one leaves the other.
    const game = load({native:nativeBridge()});
    assert.equal(game.RM, false); game.flipOpt('motion'); assert.equal(game.RM, true);
    game.setMotion(true); game.setMotion(false); assert.equal(game.RM, true);
    game.flipOpt('motion'); assert.equal(game.RM, false);
    game.setMotion(true); assert.equal(game.RM, true); assert.equal(game.$('sw-motion').disabled, true);
    assert.equal(game.$('sw-motion').attrs['aria-checked'], 'true');
  }
  {
    // Vibration off sends no haptics.
    const native = nativeBridge(), game = load({native, saved:{tutorialSeen:true, opts:{haptics:false}}});
    game.startRun(3); game.jump();
    assert.equal(ofType(native,'haptic').length, 0);
    game.pause(); game.flipOpt('haptics'); assert.equal(ofType(native,'haptic').length, 1);
  }
  {
    // On-screen buttons ride by touch, and by a click alone (Voice Control, Switch Control). One touch acts once.
    const game = load({native:nativeBridge(), saved:{tutorialSeen:true, opts:{pad:true}}});
    assert.equal(game.$('pad').hidden, true); game.startRun(3); assert.equal(game.$('pad').hidden, false);
    const press = (id,type,timeStamp) => game.$(id).listeners[type]({timeStamp});
    press('padRight','pointerdown',5000); press('padRight','click',5080);
    assert.equal(game.G.tx, game.LANE_W);
    press('padLeft','click',9000); assert.equal(game.G.tx, 0);
    press('padTuck','click',9100); assert.ok(game.G.duckT > 0);
    press('padJump','click',9200); assert.ok(game.G.jy > 0 || game.G.vy > 0);
    game.pause(); assert.equal(game.$('pad').hidden, true);
  }
  {
    // Slower pace: goals and bests still count, Game Center never hears about it, even when switched on or off mid-run.
    const flush = () => new Promise(r => setImmediate(r));
    for(const [before,during,sent] of [[false,false,1],[true,false,0],[false,true,0],[true,true,0]]){
      const native = nativeBridge(), game = load({native, saved:{tutorialSeen:true, opts:{slow:before}}});
      game.startRun(); game.clearEnts(); Object.assign(game.G,{dist:700, time:40});
      if(during){ game.pause(); game.flipOpt('slow'); game.resume(); }
      game.pause(); game.endRun();
      for(const m of native.saves()) game.window.FLY.saved(m.id,true);
      await flush();
      assert.equal(ofType(native,'runFinished').length, sent, `slow ${before}, switched ${during}`);
      assert.equal(game.S.bestDist.blue, 700);
    }
  }
  {
    // Settings opens over the menu or a paused run and always returns there.
    const game = load({native:nativeBridge(), saved:{tutorialSeen:true}});
    game.toMenu(); game.$('bSettings').click();
    assert.equal(game.$('menu').hidden, true); assert.equal(game.$('settings').hidden, false);
    game.$('bPrivacy').click();
    assert.equal(game.$('settings').hidden, true); assert.match(game.$('readFrame').src, /^legal\/privacy\.html/);
    game.$('bReadDone').click(); game.$('bSetDone').click();
    assert.equal(game.$('menu').hidden, false); assert.equal(game.$('settings').hidden, true);
    game.startRun(3); game.pause(); game.$('bPauseSettings').click(); game.$('bSetDone').click();
    assert.equal(game.G.state, 'pause'); assert.equal(game.$('pause').hidden, false);
  }
  {
    // Every policy page links only to pages that exist, and loads nothing from the network.
    const dir = path.join(__dirname,'../web/legal'), pages = fs.readdirSync(dir).filter(f => f.endsWith('.html'));
    assert.deepEqual(pages.sort(), ['accessibility.html','privacy.html','support.html','terms.html']);
    for(const f of pages){
      const html = fs.readFileSync(path.join(dir,f),'utf8');
      for(const [,href] of html.matchAll(/href="([^":]+)"/g)) assert.ok(fs.existsSync(path.join(dir,href)), `${f} → ${href}`);
      assert.ok(!/(src|<link[^>]+href)="https?:/.test(html), f+' stays offline');
    }
  }
  console.log('Settings checks passed');
}
suite().catch(e => { console.error(e); process.exit(1); });
