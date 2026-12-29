// The yeti's model: every hat and color, what he falls back to, and how he holds together in every pose.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {load,memoryStorage} = require('./harness.cjs');
const THREE = require(path.join(__dirname,'../web/vendor/three.min.js'));
const v = new THREE.Vector3(), HATS = ['none','horns','mohawk','muffs','goggles','crown','pom','sweat'];
const game = load({storage:memoryStorage(), model:true}), DEF = {fur:'#f7f3ee',hide:'#5a6378',eyes:'#e0a030',acc:'none'};
const wear = (look,g=game) => g.looks({}, {...DEF,...look}).yeti;
const parts = y => { const out = []; y.traverse(o => { if(o.isMesh && o.name.startsWith('yeti-')) out.push(o); }); return out; };
const triangles = y => { let n = 0; y.traverse(o => { if(o.isMesh) n += (o.geometry.index || o.geometry.attributes.position).count/3; }); return n; };

for(const acc of HATS){ // Each hat is a model, worn with one mane, and he stays light enough for a phone.
  const y = wear({acc}), names = parts(y).map(o => o.name);
  assert.ok(y.userData.model,acc); assert.equal(names.filter(n => n === 'yeti-fur-head').length,1,`${acc}: one mane`); assert.equal(names.filter(n => n === 'yeti-fur-body').length,1,acc);
  assert.ok(triangles(y) < 76000,`${acc}: ${triangles(y)|0} triangles`);
  for(const o of parts(y)) if(o.isSkinnedMesh){ const {skinWeight:w,skinIndex:b} = o.geometry.attributes; for(let i=0;i<w.count;i++){ assert.ok(Math.abs(w.getX(i)+w.getY(i)+w.getZ(i)+w.getW(i)-1) < 1e-4); assert.ok(Math.max(b.getX(i),b.getY(i)) < o.skeleton.bones.length); } }
  for(const g of y.userData.fur) assert.ok(g.userData.thin > 0 && g.userData.thin%3 === 0 && g.userData.thin < g.index.count,'a hot phone draws fewer locks');
}
{ // Each color reaches its own parts, and changing it adds no shapes.
  const shown = y => parts(y).map(o => [o.name,o.material]), base = shown(wear({acc:'mohawk'})), n = game.geoCount();
  for(const [key,value,moved] of [['fur','#d7e4ee',['yeti-fur-body','yeti-fur-head','yeti-pelt']],['hide','#6b5a4e',['yeti-face','yeti-hide']],['eyes','#5fb0c9',['yeti-fur-dyed']]]){
    const now = shown(wear({acc:'mohawk',[key]:value})); assert.deepEqual([...new Set(base.filter(([,m],i) => now[i][1] !== m).map(([k]) => k))].sort(),moved,key);
  }
  assert.equal(game.geoCount(),n);
}
{ // In every pose nothing flies off, the feet stay on the snow and the beard follows the jaw.
  const y = wear({}), u = y.userData, beard = () => { const o = parts(y).find(o => o.name === 'yeti-fur-head'), a = o.geometry.attributes, at = []; for(let i=0;i<a.position.count;i++) if(a.skinIndex.getX(i) === 10){ v.fromBufferAttribute(a.position,i); o.boneTransform(i,v); at.push(u.head.worldToLocal(v.clone().applyMatrix4(o.matrixWorld)).y); } return at.reduce((s,q) => s+q,0)/at.length; };
  const hang = {};
  for(const [name,p] of Object.entries({menu:['menu',1],run:['run',1,.8],stride:['run',1,2.4,.5],reach:['run',1,4,1],swipe:['run',1,1,0,1],caught:['caught',1,0,1],over:['over',2]})){
    game.yetiPose(u,...p); y.updateMatrixWorld(true); hang[name] = beard(); let low = 9;
    for(const o of parts(y)){ const at = o.geometry.attributes.position; for(let i=0;i<at.count;i+=7){ v.fromBufferAttribute(at,i); if(o.isSkinnedMesh) o.boneTransform(i,v); y.worldToLocal(v.applyMatrix4(o.matrixWorld)); assert.ok(Number.isFinite(v.x+v.y+v.z) && v.length() < 5.5,`${name} ${o.name}`); low = Math.min(low,v.y); } }
    assert.ok(low > -.2 && low < .2,`${name}: lowest point ${low.toFixed(3)}`);
  }
  assert.ok(hang.caught < hang.run-.02,'the beard drops with the jaw in a roar');
}
{ // A hat loads the first time it is worn. Until then, or if it is damaged, its code-built version is worn on the same yeti.
  const g = load({storage:memoryStorage(), model:true, skins:false}), asked = g.window.document.head.asked, was = asked.length, hats = () => parts(g.yeti).filter(o => o.name === 'yeti-gold').length;
  wear({acc:'crown'},g); assert.ok(g.yeti.userData.model); assert.equal(hats(),0); assert.deepEqual(asked.slice(was).map(t => t.src),['skins/yeti-crown.js']);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../web/skins/yeti-crown.js'),'utf8'),vm.createContext({window:g.window})); asked[was].onload(); assert.ok(hats() > 0,'the crown changes once it is in');
  const error = console.error; console.error = () => {}; try{ wear({acc:'pom'},g); g.window.GlacierSkins['yeti-pom'] = {parts:[{v:900,i:900}],locks:[],data:'AAAA'}; asked[was+1].onload(); assert.ok(wear({acc:'pom'},g).userData.model); } finally { console.error = error; }
}
assert.ok(!load({storage:memoryStorage(), model:false}).yeti.userData.model,'without yeti.js he is built in code');
console.log('Yeti model checks passed');
