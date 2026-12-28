// The rider's build: measured on the finished, posed shapes. Sizes are metres in the torso's own space.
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
// Half the width of a mesh between two heights, measured from the middle of the torso. Sleeves follow the arm bones, so leave them out.
function widthAt(rider,mesh,yLow,yHigh){
  const into = rider.userData.upper.matrixWorld.clone().invert(); let wide = 0;
  const {skinIndex:bone,skinWeight:pull} = mesh.geometry.attributes, sleeve = i => { const b = mesh.skeleton.bones[bone.getX(i)]; return pull.getX(i) > .3 && rider.userData.arms.some(q => q.a === b || q.elbow === b); };
  points(mesh).forEach((p,i) => { if(sleeve(i)) return; p.applyMatrix4(into); if(p.y > yLow && p.y < yHigh) wide = Math.max(wide,Math.abs(p.x)); });
  return wide;
}
const skins = rider => { const out = []; rider.traverse(o => { if(o.isSkinnedMesh) out.push(o); }); return out; };
const biggest = list => list.reduce((a,b) => a.geometry.attributes.position.count > b.geometry.attributes.position.count ? a : b);
function dress(jacketStyle,more={}){
  const {rider} = game.looks({jacketStyle,...more},{}), u = rider.userData; rider.updateMatrixWorld(true);
  return {rider,u,jacket:biggest(skins(rider).filter(o => o.parent === u.upper)),pants:biggest(skins(rider).filter(o => o.parent !== u.upper))};
}

{ // Hips are about as wide as the waist: no skirt on the jacket, no saddlebags on the pants.
  const bad = [];
  for(const style of ['shell','hoodie','plain','racing']){
    const {rider,jacket} = dress(style), hip = widthAt(rider,jacket,-.05,.05), waist = widthAt(rider,jacket,.12,.18);
    if(process.env.SHOW) console.log(style,'hem',hip.toFixed(3),'waist',waist.toFixed(3),'ratio',(hip/waist).toFixed(2));
    if(hip > waist*1.12) bad.push(`${style} ${(hip/waist).toFixed(2)}`);
  }
  // A thigh is a leg, not a barrel: measured around the line from hip to knee, halfway down.
  for(const style of ['shell','plain','outlaw','jacked']){
    const {u,rider,pants} = dress(style), body = u.upper.parent, all = points(pants); let r = 0;
    for(const {hip,knee} of u.legs){ const a = body.localToWorld(hip.clone()), b = body.localToWorld(knee.clone()), line = new THREE.Line3(a,b);
      for(const p of all){ const t = line.closestPointToPointParameter(p,false), d = line.at(t,new THREE.Vector3()).distanceTo(p); if(t > .35 && t < .6 && d < .16) r = Math.max(r,d); } }
    if(process.env.SHOW) console.log(style,'thigh',r.toFixed(3),'pants at hip',widthAt(rider,pants,-.05,.05).toFixed(3));
    if(r > .1) bad.push(`${style} thigh ${r.toFixed(3)}`);
  }
  assert.deepEqual(bad,[],'Too wide at the hips');
}
// Ways the rider gets posed: crouch, air and grab, plus a hard turn each way.
const POSES = {rest:[.2,1,0,0,0], ride:[.6,1,0,0,0], deep:[1,1,0,0,0], left:[.6,1,-1,0,0], right:[.6,1,1,0,0], air:[.45,1,0,1,0], grab:[.7,1,0,1,1]};
{ // The seat and hips stay under the jacket in every pose. Thighs may come out in front of it, so only points that ride with the torso count.
  const bad = [];
  for(const style of ['shell','hoodie','plain']){
    const {rider,u,jacket,pants} = dress(style);
    for(const [name,p] of Object.entries(POSES)){
      game.pose(u,...p); rider.updateMatrixWorld(true);
      const into = u.upper.matrixWorld.clone().invert(), out = points(jacket).map(q => q.applyMatrix4(into)), at = jacket.geometry.attributes.normal, seat = pants.geometry.attributes; let worst = 0;
      points(pants).forEach((q,j) => { q.applyMatrix4(into); let hold = 0; for(const k of ['X','Y','Z','W']) if(seat.skinIndex['get'+k](j) === 0) hold += seat.skinWeight['get'+k](j);
        if(q.y < .005 || q.z > .05 || hold < .6) return;   // the front hem is cut higher, over the thighs
        let near = 9, k = -1; out.forEach((o,i) => { const d = o.distanceToSquared(q); if(d < near){ near = d; k = i; } });
        if(Math.abs(at.getY(k)) < .7) worst = Math.max(worst,(q.x-out[k].x)*at.getX(k)+(q.y-out[k].y)*at.getY(k)+(q.z-out[k].z)*at.getZ(k)); });
      if(process.env.SHOW) console.log(style,name,'pants through jacket by',worst.toFixed(4));
      if(worst > .004) bad.push(`${style} ${name} ${worst.toFixed(3)}`);
    }
  }
  assert.deepEqual(bad,[],'Pants poke through the jacket');
}
{ // Long coats hang outside the legs in every pose, with and without a backpack, and stay clear of the pack.
  const bad = [], line = new THREE.Line3(), near = new THREE.Vector3(), from = (a,b,p) => (line.set(a,b),line.closestPointToPoint(p,true,near).distanceTo(p));
  for(const style of ['rockstar','pirate']) for(const extra of ['none','pack']){
    const {rider,u,pants} = dress(style,{extra}), body = u.upper.parent, {skinIndex:bone,skinWeight:pull} = pants.geometry.attributes, face = u.tails.mesh.geometry.attributes.normal;
    for(const [name,p] of Object.entries({...POSES,air2:[.2,1,.6,1,0],swing:[.8,2,-1,.4,0,1]})){
      game.pose(u,...p); rider.updateMatrixWorld(true);
      const legs = u.legs.map(l => [l.hip,l.knee,l.ankle].map(q => body.localToWorld(q.clone()))), into = u.upper.matrixWorld.clone().invert(), all = points(u.tails.mesh); let hit = 0, pack = 0, low = 9;
      all.forEach((q,i) => { if(i%u.tails.count < u.tails.w) return;   // the top row is sewn inside the jacket
        if(legs.some(([h,k,a]) => from(h,k,q) < .095 || from(k,a,q) < .088)) hit++;
        q.applyMatrix4(into); assert.ok(Number.isFinite(q.x+q.y+q.z)); low = Math.min(low,q.y);
        if(extra === 'pack' && Math.abs(q.x) < .12 && q.y > .08 && q.z < -.13) pack++;
      });
      // The seat stays under the cloth: compare it with the nearest point on the coat's outside.
      let seat = 0; const shell = all.filter((_,i) => i%(u.tails.count*2) < u.tails.count).map((q,i) => [q,Math.floor(i/u.tails.count)*u.tails.count*2+i%u.tails.count]);
      points(pants).forEach((q,j) => { q.applyMatrix4(into); if(pull.getX(j) < .7 || bone.getX(j) !== 0 || q.y > .02 || q.y < -.1 || q.z > -.03 || Math.abs(q.x) > .1) return;
        let far = 9, k = 0; for(const [o,i] of shell){ const d = o.distanceToSquared(q); if(d < far){ far = d; k = i; } }
        const o = all[k], n = new THREE.Vector3().fromBufferAttribute(face,k); seat = Math.max(seat,q.sub(o).dot(n)); });
      if(seat > .001) bad.push(`${style} ${extra} ${name} seat ${seat.toFixed(3)}`);
      if(process.env.SHOW) console.log(style,extra,name,`seat ${seat.toFixed(3)} inside legs ${hit}/${all.length}, in pack ${pack}, hangs to ${low.toFixed(2)}`);
      if(hit || pack) bad.push(`${style} ${extra} ${name} ${(100*hit/all.length).toFixed(1)}% ${pack}`);
    }
  }
  assert.deepEqual(bad,[],'Coat passes through the legs or the pack');
}
{ // Fringe stays off the legs too. A full grab is left out: the chest itself comes down on the knee there.
  const {rider,u} = dress('outlaw'), body = u.upper.parent, line = new THREE.Line3(), near = new THREE.Vector3();
  const fringe = []; rider.traverse(o => { if(o.name === 'fringe') fringe.push(o); });
  assert.equal(fringe.length,1);
  for(const [name,p] of Object.entries(POSES)){ if(name === 'grab') continue; game.pose(u,...p); rider.updateMatrixWorld(true);
    const closest = mesh => { let d = 9; for(const q of points(mesh)) for(const l of u.legs){ line.set(body.localToWorld(l.hip.clone().lerp(l.knee,.35)),body.localToWorld(l.knee.clone())); d = Math.min(d,line.closestPointToPoint(q,true,near).distanceTo(q)); } return d; };
    const strands = closest(fringe[0]);
    if(process.env.SHOW) console.log('outlaw',name,`fringe ${strands.toFixed(3)} from the thigh line`);
    assert.ok(strands > .085,`Fringe in a leg: ${name}`); }
}
{ // Every outfit stays inside the triangle budget, counting only what is drawn.
  const heavy = [];
  for(const [style,headgear] of [['shell','helmet'],['hoodie','beanie'],['plain','hood'],['racing','summit'],['jacked','sweatband'],['outlaw','cowboy'],['rockstar','rocker'],['pirate','tricorn']]){
    const {rider} = dress(style,{headgear,extra:'pack'}); let n = 0;
    rider.traverseVisible(o => { if(o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count)/3; });
    if(process.env.SHOW) console.log(style,Math.round(n),'triangles');
    if(n > 75000) heavy.push(`${style} ${Math.round(n)}`);
  }
  assert.deepEqual(heavy,[],'Too many triangles');
}
{ // Hard gear is not cloth: helmets and boots carry no fabric folds or weave.
  const {rider} = dress('shell',{headgear:'helmet'}), kinds = {}; rider.traverse(o => { if(o.isMesh && o.name) kinds[o.name] = o.material.userData.kind; });
  assert.equal(kinds.helmet,'matte'); assert.equal(kinds.boot,'leather'); assert.equal(kinds.goggles,'mirror');
}
{ // The yeti sheds at least 30% of his fur when the phone is hot or slow, gets it back when it cools, and is never bare underneath.
  const hot = load({storage:memoryStorage()});
  const drawn = o => Math.min(o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count,o.geometry.drawRange.count)/3;
  const parts = () => { const out = []; hot.yeti.visible = true; hot.yeti.traverseVisible(o => { if(o.isMesh) out.push(o); }); return out; };
  const tufts = () => parts().filter(o => o.material.userData.kind === 'fur').reduce((n,o) => n+drawn(o),0);
  const covered = why => { // One skin from the ankles to the crown, all of it drawn, in the fur's own color.
    const want = new THREE.Color(hot.S.yeti.fur), skin = parts().filter(o => o.isSkinnedMesh && o.material.userData.kind === 'pelt');
    assert.equal(skin.length,1,`${why}: body under the fur`); assert.ok(drawn(skin[0]) >= skin[0].geometry.index.count/3,why);
    const c = skin[0].material.color, k = c.g/want.g; assert.ok(k > .7 && k <= 1 && Math.abs(c.r/want.r-k) < .03 && Math.abs(c.b/want.b-k) < .03,`${why}: skin color`);
    skin[0].geometry.computeBoundingBox(); const b = skin[0].geometry.boundingBox; assert.ok(b.min.y < .35 && b.max.y > 2.9,why);
  };
  hot.looks({},{fur:'#9c93b8'}); const full = tufts(); covered('cool');
  if(process.env.SHOW) console.log('yeti fur',full,'triangles');
  hot.thermal(2); if(process.env.SHOW) console.log('hot',tufts()); assert.ok(tufts() <= full*.7,`Hot yeti keeps ${tufts()} of ${full}`); assert.ok(tufts() > full*.4); covered('hot');
  for(const acc of ['pom','none']){ hot.looks({},{acc}); assert.ok(tufts() <= full*.72,`Hot yeti in ${acc}`); covered(acc); }   // a new look while hot stays thin
  hot.thermal(1); assert.equal(tufts(),full,'Fur comes back');
  for(let i=0;i<70;i++) hot.keepPace(40); assert.equal(hot.quality,1); assert.equal(tufts(),full);
  for(let i=0;i<70;i++) hot.keepPace(40); assert.equal(hot.quality,2); assert.ok(tufts() <= full*.7,'Slow phone'); covered('slow');
}
{ // His fur sways as he runs, and hangs still with Reduce Motion.
  for(const reduced of [false,true]){
    const g = load({reduced,storage:memoryStorage(),saved:{tutorialSeen:true}}); let most = 0;
    g.startRun(); for(let i=0;i<40;i++){ g.G.gap = .2; g.step(1/60); g.render(); most = Math.max(most,g.yeti.userData.sway.length()); }
    if(reduced) assert.equal(most,0); else assert.ok(most > .01 && most < .2,`sway ${most}`);
  }
}
console.log('Figure checks passed');
