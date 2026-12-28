// Characters: outfits, old saves and materials. Shader output still needs checking on a screen.
const assert = require('node:assert/strict');
const {load, memoryStorage} = require('./harness.cjs');
const meshes = who => { const out = []; who.traverse(o => { if(o.isMesh) out.push(o); }); return out; };
const plain = o => JSON.parse(JSON.stringify(o));

{ // A new player starts in the park hoodie and beanie.
  const {S} = load({storage:memoryStorage()});
  assert.equal(S.rider.jacketStyle,'hoodie'); assert.equal(S.rider.headgear,'beanie'); assert.equal(S.rider.boardStyle,'lines');
}
{ // A returning player keeps the look they had, including anything an old save never recorded.
  const {S} = load({storage:memoryStorage(), saved:{tutorialSeen:true, rider:{name:'Sam', pants:'#6e5bc9'}}});
  assert.equal(S.rider.pants,'#6e5bc9'); assert.equal(S.rider.jacket,'#e8562a'); assert.equal(S.rider.jacketStyle,'plain');
  assert.equal(S.rider.board,'#edb65a'); assert.equal(S.rider.boardStyle,'solid'); assert.equal(S.rider.gaiter,'#3fb6b0');
  assert.equal(S.rider.headgear,'helmet','A save from before headgear keeps its helmet');
  const shell = load({storage:memoryStorage(), saved:{tutorialSeen:true, rider:{jacketStyle:'shell', headgear:'helmet', jacket:'#f1eef5', panel:'#86c0cb', pants:'#b4b7c0'}}}).S.rider;
  assert.equal(shell.jacketStyle,'shell'); assert.equal(shell.headgear,'helmet'); assert.equal(shell.pants,'#b4b7c0');
  const own = load({storage:memoryStorage(), saved:{tutorialSeen:true, rider:{jacketStyle:'hoodie', headgear:'hood', jacket:'#d94a7a', panel:'#edb65a'}}}).S.rider;
  assert.equal(own.jacketStyle,'hoodie'); assert.equal(own.headgear,'hood'); assert.equal(own.jacket,'#d94a7a'); assert.equal(own.panel,'#edb65a');
  const full = {name:'Ann', jacket:'#d94a7a', pants:'#d8d2e6', jacketStyle:'plain', headgear:'beanie', helmet:'#edb65a', lens:'#e0a030', gaiter:'#d94a7a', skin:'#6a4028', board:'#f1eef5', boardStyle:'split', trail:'none', extra:'pack', pet:'none'};
  const again = load({storage:memoryStorage(), saved:{tutorialSeen:true, rider:full}});
  const {panel, ...rest} = plain(again.S.rider);
  assert.deepEqual(rest,full); assert.ok(panel);
}
{ // Every headgear goes with both outfits, in real materials with no outline layer, and switching outfits leaks no shapes or materials.
  const game = load({storage:memoryStorage()});
  const round = () => { for(const jacketStyle of ['hoodie','shell']) for(const headgear of ['helmet','beanie','hood','summit','sweatband','cowboy','rocker','tricorn']) for(const extra of ['none','pack']){
    const {rider,yeti} = game.looks({jacketStyle,headgear,extra},{}), all = meshes(rider);
    for(const o of [...all,...meshes(yeti)]){ assert.ok(!o.userData.ink,'No outlines'); assert.ok(!o.material.isMeshToonMaterial,'No flat comic color'); }
    const {thigh} = rider.userData.legs[0], jacket = all.find(o => o.isSkinnedMesh && o.parent === rider.userData.upper && o.skeleton.bones.includes(thigh));
    assert.ok(jacket.material.isMeshStandardMaterial); assert.equal(jacket.material.userData.zone,jacketStyle); assert.equal(jacket.receiveShadow,true); assert.equal(jacket.castShadow,true);
    for(const o of all) for(const k of ['position','normal']) if(o.geometry.attributes[k]) assert.ok(o.geometry.attributes[k].array.every(Number.isFinite),`${jacketStyle} ${headgear} ${k}`);
  } };
  round(); const n = game.geoCount(), m = game.matCount(); round(); assert.equal(game.geoCount(),n); assert.equal(game.matCount(),m);
}
{ // The panel color is a real choice, and changes the material rather than the shape.
  const game = load({storage:memoryStorage()});
  game.looks({jacketStyle:'shell',panel:'#e8562a'},{}); const n = game.geoCount();
  game.looks({panel:'#6e5bc9'},{}); assert.equal(game.geoCount(),n);
}
{ // Results sit under the aurora whatever section the run ended in, and the next run gets its own sky back.
  const game = load({storage:memoryStorage(), saved:{tutorialSeen:true}});
  game.startRun(); game.G.dist = 842; game.render(0); assert.equal(game.VIEW.stars,0);
  game.pause(); game.endRun(); game.render(0); assert.equal(game.G.state,'over'); assert.equal(game.VIEW.stars,.85);
  game.startRun(); game.render(0); assert.equal(game.VIEW.stars,0);
}
{ // Free jackets hang over the hips, so their cloth follows the thighs as well as the torso and arms.
  const game = load({storage:memoryStorage()});
  for(const jacketStyle of ['shell','hoodie','plain','racing']){
    const u = game.looks({jacketStyle},{}).rider.userData, thighs = u.legs.map(l => l.thigh);
    const cloth = meshes(u.upper).find(o => o.isSkinnedMesh && thighs.every(t => o.skeleton.bones.includes(t)));
    assert.ok(cloth,jacketStyle); assert.ok(cloth.geometry.attributes.skinIndex.array.some(i => i >= 5),jacketStyle);
  }
}
{ // Getting caught says so, keeps the joke in the notes, and shows the numbers.
  const game = load({storage:memoryStorage(), saved:{tutorialSeen:true}});
  game.startRun(); for(let i=0;i<30;i++) game.step(1/60);
  Object.assign(game.G,{dist:3223, flakes:175}); game.caught(); for(let i=0;i<200 && game.G.state !== 'over';i++) game.step(1/60);
  assert.equal(game.G.state,'over'); game.render(0);
  assert.equal(game.$('oTitle').textContent,'Caught.'); assert.equal(game.$('overStory').textContent,'Skill issue');
  assert.ok(game.$('oQuote').textContent.length > 5); assert.equal(game.$('oBest').textContent,'New best score!'); assert.equal(game.$('oBadge').className,'new');
  assert.equal(game.$('oFlakes').textContent,'175');
}
{ // The yeti is Frutiger unless the player named him. The old default moves over; a chosen name stays.
  const name = yeti => load({storage:memoryStorage(), ...(yeti ? {saved:{tutorialSeen:true, yeti}} : {})}).S.yeti.name;
  assert.equal(name(),'Frutiger'); assert.equal(name({name:'Mogul'}),'Frutiger'); assert.equal(name({name:'Steve'}),'Steve');
}
console.log('Look checks passed');
