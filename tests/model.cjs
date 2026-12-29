// The park rider's model: when it is worn, what it falls back to, and how it sits on the game's bones. Sizes are metres.
const assert = require('node:assert/strict');
const path = require('node:path');
const {load,memoryStorage} = require('./harness.cjs');
const THREE = require(path.join(__dirname,'../web/vendor/three.min.js'));
const fresh = (model = true) => load({storage:memoryStorage(), model}), v = new THREE.Vector3();
const parts = rider => { const out = {}; rider.traverse(o => { if(o.name.startsWith('glacier-')) out[o.name.slice(8)] = o; }); return out; };
function points(mesh,every=1){
  const at = mesh.geometry.attributes.position, out = [];
  for(let i=0;i<at.count;i+=every){ v.fromBufferAttribute(at,i); mesh.boneTransform(i,v); out.push(v.clone().applyMatrix4(mesh.matrixWorld)); }
  return out;
}
const POSES = {rest:[.2,1,0,0,0], ride:[.6,1,0,0,0], deep:[1,1,0,0,0], left:[.6,1,-1,0,0], right:[.6,1,1,0,0], air:[.45,1,0,1,0], grab:[.7,1,0,1,1]};
const game = fresh(), DEF = {jacketStyle:'hoodie',headgear:'beanie',extra:'none'}, wear = look => game.looks({...DEF,...look},{}).rider;

{ // The starting outfit wears it. Every other outfit, hat and pack is still built in code.
  assert.ok(game.rider.userData.model);
  for(const look of [{jacketStyle:'shell'},{jacketStyle:'plain'},{jacketStyle:'pirate'},{headgear:'hood'},{headgear:'helmet'},{extra:'pack'}]) assert.ok(!wear(look).userData.model,JSON.stringify(look));
}
{ // A missing or damaged file leaves the rider built in code, not a broken game.
  assert.ok(!fresh(false).rider.userData.model);
  const error = console.error; console.error = () => {};
  try{ for(const bad of ['window.Glacier = {}','window.Glacier = {joints:{},parts:[{slot:"jacket",v:900,i:900}],lo:[0,0,0],hi:[1,1,1],data:"AAAA"}']) assert.ok(!fresh(bad).rider.userData.model); } finally { console.error = error; }
}
{ // Each color reaches its own part and no other, and changing it adds no shapes.
  const base = parts(wear({})), shown = p => Object.fromEntries(Object.entries(p).map(([k,o]) => [k,o.material])), n = game.geoCount(), was = shown(base);
  for(const [key,value,moved] of [['jacket','#d94a7a',['jacket']],['panel','#e8562a',['panel']],['pants','#6e5bc9',['pants','patch']],['helmet','#edb65a',['helmet']],['gaiter','#e8562a',['gaiter']],['lens','#e0a030',['lens']]]){
    const old = game.S.rider[key], now = shown(parts(wear({[key]:value}))); wear({[key]:old});
    assert.deepEqual(Object.keys(was).filter(k => was[k] !== now[k]).sort(),moved,key);
  }
  assert.equal(game.geoCount(),n);
}
{ // Weights add up, and in every pose the boots stand on the board, limbs keep their length and the grab reaches the deck.
  const rider = wear({}), u = rider.userData, all = parts(rider);
  for(const o of Object.values(all)){ const {skinWeight:w,skinIndex:b} = o.geometry.attributes;
    for(let i=0;i<w.count;i++){ assert.ok(Math.abs(w.getX(i)+w.getY(i)+w.getZ(i)+w.getW(i)-1) < 1e-4); assert.ok(b.getX(i) < o.skeleton.bones.length); } }
  let near = 9, stretch = 1;
  for(const [name,p] of Object.entries(POSES)){
    game.pose(u,...p); rider.updateMatrixWorld(true);
    for(const o of Object.values(all)) for(const q of points(o,9)) assert.ok(Number.isFinite(q.x+q.y+q.z) && q.length() < 2,`${name} ${o.name}`);
    const sole = Math.min(...points(all.boot).map(q => u.tilt.worldToLocal(q).y)); assert.ok(sole > .03 && sole < .11,`${name} boots at ${sole.toFixed(3)}`);
    for(const l of u.legs) for(const [a,b] of [[l.hip,l.knee],[l.knee,l.ankle]]) stretch = Math.max(stretch,a.distanceTo(b)/.275);
    if(name === 'grab') near = u.tilt.worldToLocal(u.arms[1].mitten.getWorldPosition(new THREE.Vector3())).y;
  }
  if(process.env.SHOW) console.log('grab hand above the board',near.toFixed(3),'leg stretch',stretch.toFixed(3));
  assert.ok(near <= .1984,`Grab hand ${near.toFixed(3)}`); assert.ok(stretch < 1.03,`Legs stretch ${stretch.toFixed(3)}`);
}
console.log('Rider model checks passed');
