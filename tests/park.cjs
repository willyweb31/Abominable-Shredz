// The park rider: hoodie, hood, pockets, lift pass and stance, measured on the finished, posed shapes. Sizes are metres.
const assert = require('node:assert/strict');
const path = require('node:path');
const {load,memoryStorage} = require('./harness.cjs');
const THREE = require(path.join(__dirname,'../web/vendor/three.min.js'));
const game = load({storage:memoryStorage()}), v = new THREE.Vector3();

// Where every point of a mesh ends up once its bones have moved it, in world space.
function points(mesh){
  const at = mesh.geometry.attributes.position, out = [];
  for(let i=0;i<at.count;i++){ v.fromBufferAttribute(at,i); if(mesh.isSkinnedMesh) mesh.boneTransform(i,v); out.push(v.clone().applyMatrix4(mesh.matrixWorld)); }
  return out;
}
const skins = rider => { const out = []; rider.traverse(o => { if(o.isSkinnedMesh) out.push(o); }); return out; };
const biggest = list => list.reduce((a,b) => a.geometry.attributes.position.count > b.geometry.attributes.position.count ? a : b);
function dress(jacketStyle,more={}){
  const {rider} = game.looks({jacketStyle,...more},{}), u = rider.userData; rider.updateMatrixWorld(true);
  return {rider,u,jacket:biggest(skins(rider).filter(o => o.parent === u.upper)),pants:biggest(skins(rider).filter(o => o.parent !== u.upper))};
}

const POSES = {rest:[.2,1,0,0,0], ride:[.6,1,0,0,0], deep:[1,1,0,0,0], left:[.6,1,-1,0,0], right:[.6,1,1,0,0], air:[.45,1,0,1,0], grab:[.7,1,0,1,1]};
const GRAB = .1974, HEADGEAR = ['helmet','beanie','hood','summit','sweatband','cowboy','rocker','tricorn'];
{ // Sleeves are sleeves, not tubes, and the folded hood never enters the head.
  const {rider,u,jacket} = dress('hoodie',{headgear:'beanie'}), mid = new THREE.Vector3(), line = new THREE.Line3(); let r = 0;
  const all = points(jacket);
  for(const {elbow,s} of u.arms){ line.set(elbow.localToWorld(new THREE.Vector3()),elbow.localToWorld(new THREE.Vector3(s*.159,.014,.069)));
    const {skinIndex:bone,skinWeight:pull} = jacket.geometry.attributes;
    for(let i=0;i<all.length;i++){ const p = all[i]; if(jacket.skeleton.bones[bone.getX(i)] !== elbow || pull.getX(i) < .7) continue; const t = line.closestPointToPointParameter(p,false); if(t > .15 && t < .5){ const d = line.at(t,mid).distanceTo(p); if(d < .11) r = Math.max(r,d); } } }
  if(process.env.SHOW) console.log('hoodie sleeve',r.toFixed(3));
  assert.ok(r <= .075,`Hoodie sleeve ${r.toFixed(3)}`);
  for(const headgear of HEADGEAR){ const {rider,u,jacket} = dress('hoodie',{headgear});
    for(const [name,p] of Object.entries(POSES)){ game.pose(u,...p); rider.updateMatrixWorld(true);
      const c = u.head.localToWorld(new THREE.Vector3(0,.012,-.006)); let near = 9; for(const q of points(jacket)) near = Math.min(near,q.distanceTo(c));
      assert.ok(near > .094,`Hood in the head: ${headgear} ${name} ${near.toFixed(3)}`); } }
}
{ // Pockets lie on the thigh; the pass hangs outside both legs; hands ride low but a grab still reaches the board.
  const line = new THREE.Line3(), at = new THREE.Vector3(), gap = (body,l,p) => (line.set(body.localToWorld(l.hip.clone()),body.localToWorld(l.knee.clone())),line.closestPointToPoint(p,true,at).distanceTo(p));
  for(const style of ['hoodie','shell','plain']){
    const {rider,u,pants} = dress(style), body = u.upper.parent, pockets = []; rider.traverse(o => { if(o.name === 'pocket') pockets.push(o); });
    assert.equal(pockets.length,4,'Two pockets and two flaps'); assert.ok(u.pass,'A lift pass');
    // How far each pocket stands off the nearest point of the pants, whose own points are up to 1 cm away sideways.
    const cloth = points(pants);
    for(const o of pockets){ const off = points(o).map(p => Math.sqrt(cloth.reduce((m,q) => Math.min(m,q.distanceToSquared(p)),9))).sort((x,y) => x-y), most = off[off.length-1], mid = off[off.length>>1];
      if(process.env.SHOW) console.log(style,'pocket off the thigh',mid.toFixed(4),most.toFixed(4));
      assert.ok(mid <= .02 && most <= .03,`${style} pocket stands ${mid.toFixed(3)} off the thigh, ${most.toFixed(3)} at most`); assert.ok(mid > .004,`${style} pocket is sunk in the thigh`); }
    for(const [name,q] of Object.entries(POSES)){ game.pose(u,...q); rider.updateMatrixWorld(true);
      u.pass.traverse(o => { if(o.isMesh) for(const p of points(o)) for(const l of u.legs) assert.ok(gap(body,l,p) > .088,`${style} pass in a leg: ${name} ${gap(body,l,p).toFixed(3)}`); }); }
  }
  // Lowered hands stay out of the legs, in every outfit and through a turn.
  const worst = [];
  for(const style of ['hoodie','shell','plain','jacked','rockstar','pirate']){ const {rider,u} = dress(style), body = u.upper.parent; let near = 9, when = '';
    for(const cr of [0,.3,.6,1]) for(const turn of [-1,0,1]){ game.pose(u,cr,1,turn); rider.updateMatrixWorld(true);
      for(const {mitten} of u.arms) mitten.traverse(o => { if(o.isMesh) for(const p of points(o)) for(const l of u.legs){ const d = gap(body,l,p); if(d < near){ near = d; when = `crouch ${cr} turn ${turn}`; } } }); }
    if(process.env.SHOW) console.log(style,'hand to thigh',near.toFixed(3),when); if(near < .085) worst.push(`${style} ${near.toFixed(3)} ${when}`); }
  assert.deepEqual(worst,[],'Hand in a leg');
  const {rider,u} = dress('hoodie'), hand = i => u.arms[i].mitten.getWorldPosition(new THREE.Vector3()), shoulder = i => u.arms[i].a.getWorldPosition(new THREE.Vector3());
  game.pose(u,...POSES.grab); rider.updateMatrixWorld(true); const reach = u.tilt.worldToLocal(hand(1)).y; if(process.env.SHOW) console.log('grab hand above the board',reach.toFixed(4));
  assert.ok(reach <= GRAB+.001,`Grab hand ${reach.toFixed(4)}`);
  game.pose(u,.44,0,0,0,0); rider.updateMatrixWorld(true);
  for(const i of [0,1]){ const drop = shoulder(i).y-hand(i).y; if(process.env.SHOW) console.log('hand',i,'below shoulder',drop.toFixed(3)); assert.ok(drop > .2,`Hand ${i} rides high`); }
}
console.log('Park rider checks passed');
