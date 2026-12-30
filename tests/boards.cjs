// The boards: the guitar's Blender model, the printed boards, what they fall back to, and how they sit on the snow and in the yeti's hand.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {load,memoryStorage} = require('./harness.cjs');
const THREE = require(path.join(__dirname,'../web/vendor/three.min.js'));
const v = new THREE.Vector3(), PRINTS = ['skull','sighting','ronin'], STYLES = ['lines','solid','stripe','split','switchback','aurora','sunrise','barbell','saloon','guitar','ship',...PRINTS];
const game = load({storage:memoryStorage(), model:true});
const ride = (look,g=game) => g.looks({boardStyle:'solid',board:'#edb65a',jacketStyle:'hoodie',headgear:'beanie',...look},{}).rider;
const deckOf = r => r.userData.deck, meshes = r => { const out = []; deckOf(r).traverse(o => { if(o.isMesh) out.push(o); }); return out; };
const modeled = r => deckOf(r).name.startsWith('board-guitar');
const each = (o,f) => { const at = o.geometry.attributes.position; for(let i=0;i<at.count;i++) f(v.fromBufferAttribute(at,i)); };

for(const boardStyle of STYLES){ // Every board rests on the snow, at the same height, and says which points do so.
  const r = ride({boardStyle}), deck = deckOf(r); let low = 9; each(deck,p => { low = Math.min(low,p.y); });
  assert.ok(Math.abs(low-.015) < 1e-4,`${boardStyle}: base at ${low}`); assert.ok(deck.visible && deck.geometry.userData.under.length > 20,boardStyle);
  game.render(); r.updateMatrixWorld(true); r.traverse(o => assert.ok(o.matrixWorld.elements.every(Number.isFinite),`${boardStyle}: ${o.name || o.type} is lost`));
}
{ // The guitar is light, and level where the boots stand.
  const r = ride({boardStyle:'guitar'}), all = meshes(r); assert.ok(modeled(r)); assert.ok(all.length <= 8,`${all.length} meshes`);
  const triangles = all.reduce((n,o) => n+o.geometry.index.count/3,0); assert.ok(triangles <= 6000,`${triangles} triangles`);
  assert.deepEqual(all.map(o => o.name.replace('board-guitar-','')).sort(),['black','chrome','cream','gold','lacquer','maple','rosewood']);
  for(const o of all) each(o,p => { assert.ok(Math.abs(p.x) < .24 && Math.abs(p.z) < .8011,`${o.name} sticks out`); if(p.x > -.13 && p.x < .14 && (p.z > -.29 && p.z < -.12 || p.z > .13 && p.z < .27)) assert.ok(p.y < .0551,`${o.name} pokes into a boot: ${p.y}`); });
}
for(const model of [true,false]){ // The yeti's hand closes on wood, not on the air beside the slim neck.
  const g = load({storage:memoryStorage(), model}), r = ride({boardStyle:'guitar'},g), grip = r.userData.deckGrip; let wide = 0;
  for(const o of meshes(r)) if(!model || /maple/.test(o.name)){ const at = o.geometry.attributes.position; for(let i=0;i<at.count;i++) if(at.getZ(i) > -.5 && at.getZ(i) < -.25) wide = Math.max(wide,Math.abs(at.getX(i))); }
  assert.ok(Math.abs(Math.abs(grip.x)-wide) < .012,`grip ${grip.x}, neck ${wide}`); assert.equal(ride({boardStyle:'solid'},g).userData.deckGrip.x,-.152);
}
{ // The three prints share one sheet inside the deck's edge. They are free, and set their own edge color.
  const sheets = PRINTS.map(boardStyle => { const r = ride({boardStyle}), art = meshes(r).filter(o => o.name === 'board-'+boardStyle); assert.equal(art.length,1,boardStyle); assert.ok(art[0].material.map,boardStyle); return art[0]; });
  assert.equal(new Set(sheets.map(o => o.geometry)).size,1); assert.equal(new Set(sheets.map(o => o.material)).size,3);
  each(sheets[0],p => assert.ok(p.y > .055 && p.y < .17)); const uv = sheets[0].geometry.attributes.uv.array; assert.ok(uv.every(q => q >= 0 && q <= 1));
  for(const boardStyle of [...PRINTS,'guitar']){ game.S.rider.boardStyle = boardStyle; assert.equal(game.effective('rider').boardStyle,boardStyle,'free to ride'); }
  const n = [game.geoCount(),game.matCount()]; for(const boardStyle of PRINTS) for(const board of ['#edb65a','#f1eef5']) ride({boardStyle,board}); assert.deepEqual([game.geoCount(),game.matCount()],n,'nothing new is made when they are worn again');
}
{ // The guitar loads the first time it is ridden. Until then, or if its file is missing or damaged, the version built in code is ridden.
  const g = load({storage:memoryStorage(), model:true, skins:false}), asked = g.window.document.head.asked, was = asked.length;
  assert.ok(!modeled(ride({boardStyle:'guitar'},g))); assert.deepEqual(asked.slice(was).map(t => t.src),['skins/board-guitar.js']); assert.ok(meshes(g.rider).length > 8,'the stand-in has its strings');
  asked[was].onerror(); assert.ok(!modeled(ride({boardStyle:'guitar'},g))); assert.equal(asked.length,was+2,'a missing file is asked for again');
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../web/skins/board-guitar.js'),'utf8'),vm.createContext({window:g.window})); asked[was+1].onload(); assert.ok(modeled(g.rider),'the board changes once it is in');
  const error = console.error; console.error = () => {}; try{ for(const bad of [{parts:[{on:'deck',mat:'black',v:900,i:900,lo:[0,0,0],hi:[1,1,1]}],locks:[],data:'AAAA'},{parts:[],locks:[],data:''}]){ const h = load({storage:memoryStorage(), model:true, skins:false}); h.window.GlacierSkins = {'board-guitar':bad}; assert.ok(!modeled(ride({boardStyle:'guitar'},h))); h.render(); } } finally { console.error = error; }
}
console.log('Board checks passed');
