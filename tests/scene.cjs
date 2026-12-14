// Run with node tests/scene.cjs. Uses the actual Three.js scene graph and camera.
// The DOM and GPU are stubbed. This does not measure iPhone frame time or shader output.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../web/vendor/three.min.js');
const read = name => fs.readFileSync(path.join(__dirname, '../web', name), 'utf8');

class TestRenderer {
  render(scene, camera) { scene.updateMatrixWorld(); camera.updateMatrixWorld(); }
  setViewport() {}
  setScissor() {}
  setScissorTest() {}
  setClearColor() {}
  setSize() {}
  setPixelRatio() {}
  clear() {}
}
function load(reduced) {
  const noop = () => {};
  const drawing = new Proxy({}, {get: (_,key) => key.startsWith('create') ? () => ({addColorStop:noop}) : noop});
  const element = () => ({
    style:{}, classList:{toggle:noop}, focus:noop, setAttribute:noop, insertBefore:noop, addEventListener:noop,
    getContext:()=>drawing, getBoundingClientRect:()=>({width:390,height:844}), offsetHeight:320
  });
  const document = {getElementById:element, createElement:element, addEventListener:noop};
  let motionChanged;
  const matchMedia = () => ({matches:reduced, addEventListener(_, listener){ motionChanged=listener; }});
  const env = vm.createContext({
    window:{matchMedia,addEventListener:noop}, document, console, location:{search:''},
    THREE:{...THREE, WebGLRenderer:TestRenderer}, performance, requestAnimationFrame:noop,
    setTimeout:noop, clearTimeout:noop
  });
  vm.runInContext(read('alpine.js'),env);
  const source=read('index.html').split('<script>')[1].split('</script>')[0];
  // Exercise the game closure without starting the browser's animation loop.
  const game = vm.runInContext(source.slice(0,source.indexOf('const hot = window.'))+`
    initGL(); wire(); resize(); S.muted=true;
    return {G,V,S,scene,camera,yeti,rider,snow,trail,pts,startRun,step,render,jump,duck,hit,pause,resume,
      caught,toMenu,looks(r,y){
        Object.assign(S.rider,r); Object.assign(S.yeti,y); applyLooks();
        return {rider,yeti};
      },thermal:window.FLY.thermal,custom(who){tab=who; setState('custom')}};
  })();`,env);
  game.setMotion = matches => motionChanged({matches});
  return game;
}

for(const reduced of [false,true]){
  const game=load(reduced);
  const {G,V,scene,camera,yeti,rider,trail,snow,pts}=game;
  const ray=new THREE.Raycaster(), point=new THREE.Vector3(), boardToSlope=new THREE.Matrix4();
  const finite = a => a.every(Number.isFinite);
  function tick(dt=1/60){
    game.step(dt); game.render();
    assert.ok(finite(camera.projectionMatrix.elements));
    assert.ok(finite(trail.geometry.attributes.position.array));
  }
  function checkFraming(actor){
    actor.traverseVisible(mesh=>{
      if(!mesh.isMesh || mesh.material.transparent) return;
      const vertices=mesh.geometry.attributes.position;
      for(let i=0;i<vertices.count;i++){
        point.fromBufferAttribute(vertices,i).applyMatrix4(mesh.matrixWorld).project(camera);
        assert.ok(Math.abs(point.x)<1 && Math.abs(point.y)<1, 'Preview character clipped');
      }
    });
  }
  function checkChase(){
    assert.ok(rider.visible && yeti.visible);
    if(G.gap<.26){
      point.set(0,2.23,0).applyMatrix4(yeti.userData.bodyG.matrixWorld).project(camera);
      assert.ok(point.x>-1.24,'Close yeti moved too far off screen');
    }
    for(const height of [.17,.73,1.14]){
      point.set(0,height,0).applyMatrix4(rider.userData.tilt.matrixWorld);
      ray.ray.origin.copy(camera.position);
      ray.ray.direction.subVectors(point,camera.position).normalize();
      ray.far=point.distanceTo(camera.position);
      assert.equal(ray.intersectObject(yeti,true).length,0,'Yeti blocked rider');
    }
    const {deck}=rider.userData;
    const vertices=deck.geometry.attributes.position;
    boardToSlope.copy(rider.parent.matrixWorld).invert().multiply(deck.matrixWorld);
    let lowest=Infinity;
    for(let i=0;i<vertices.count;i++){
      lowest=Math.min(lowest,point.fromBufferAttribute(vertices,i).applyMatrix4(boardToSlope).y);
    }
    assert.ok(Math.abs(lowest-G.jy-.015)<1e-5,'Board did not follow the snow or jump height');
  }
  for(const [W,H] of [[375,667],[390,844],[430,932]]){
    Object.assign(V,{W,H});
    game.toMenu(); tick();
    [rider,yeti].forEach(checkFraming);
    for(const tx of [-4.2,-2.1,2.1,4.2]){
      game.startRun();
      Object.assign(G,{time:0,speed:23,tx,gap:.25,nextThrow:10});
      for(let i=0;i<60;i++){
        tick();
        checkChase();
      }
    }
    for(const tx of [-4.2,4.2]){
      game.startRun();
      Object.assign(G,{time:0,speed:23,tx,gap:.82,nextThrow:10});
      for(let i=0;i<12;i++)tick();
      game.hit('hard');
      for(let i=0;i<36;i++){
        if(i===4) game.jump();
        if(i===15) game.duck();
        tick(); checkChase();
      }
    }
  }
  game.startRun();
  game.jump(); tick(); assert.ok(G.jy>0);
  game.duck(); tick(); assert.equal(G.jy,0); assert.ok(G.duckT>0);
  game.pause(); const distance=G.dist; tick(); assert.equal(G.dist,distance);
  game.resume(); tick(); assert.ok(G.dist>distance);
  game.thermal(2); assert.equal(snow.geometry.drawRange.count,reduced?0:80);
  game.setMotion(!reduced); assert.equal(snow.geometry.drawRange.count,reduced?80:0);
  game.setMotion(reduced); assert.equal(snow.geometry.drawRange.count,reduced?0:80);
  game.thermal(0); assert.equal(snow.geometry.drawRange.count,reduced?0:240);
  for(let i=0;i<350;i++){ G.mercy=2; tick(.03); }
  assert.ok(G.dist>150,'Scenery did not wrap');
  scene.traverse(o=>{
    assert.ok(finite(o.matrixWorld.elements));
    if(o.isInstancedMesh) assert.ok(finite(o.instanceMatrix.array));
  });
  game.caught(); for(let i=0;i<90 && G.state==='caught';i++)tick();
  assert.equal(G.state,'over');
  const deckGrip=new THREE.Vector3(), handGrip=new THREE.Vector3();
  const initialPitch=yeti.userData.arms[1].rotation.x;
  for(let i=0;i<36;i++){
    tick();
    rider.userData.deck.localToWorld(deckGrip.copy(rider.userData.deckGrip));
    yeti.userData.grip.getWorldPosition(handGrip);
    assert.ok(deckGrip.distanceTo(handGrip)<1e-6,'Raised hand lost the board');
    [rider,yeti].forEach(checkFraming);
  }
  assert.equal(initialPitch===yeti.userData.arms[1].rotation.x,reduced);
  game.startRun(); tick();
  const {x,y,z}=rider.userData.tilt.rotation;
  assert.deepEqual([x,y,z].map(Math.abs),[0,0,0]);
  game.custom('rider'); tick(); assert.ok(rider.visible && !yeti.visible);
  game.custom('yeti'); tick(); assert.ok(yeti.visible && !rider.visible);
  game.toMenu(); tick(); assert.ok(rider.visible && yeti.visible && !pts.visible);
  // A changed outfit must rebuild the articulated groups and keep every joint connected.
  for(const headgear of ['helmet','hood','beanie']){
    for(const boardStyle of ['solid','split','stripe']){
      for(const acc of ['none','horns','mohawk','muffs']){
        const actors=game.looks({headgear,boardStyle,extra:boardStyle==='solid'?'none':'pack'},{acc});
        for(const [W,H] of [[375,667],[430,932]]){
          Object.assign(V,{W,H});
          for(const who of ['rider','yeti']){
            game.custom(who); tick(); checkFraming(actors[who]);
          }
        }
        game.toMenu(); tick();
        Object.values(actors).forEach(checkFraming);
        game.startRun(); G.gap=.22; G.tx=-2.1;
        for(let i=0;i<22;i++){
          if(i===6) game.jump();
          if(i===15) game.duck();
          tick();
          const {legs,upper}=actors.rider.userData;
          for(const {hip,ankle,knee} of legs){
            assert.ok(Math.abs(hip.distanceTo(knee)-.225)<1e-6);
            assert.ok(Math.abs(ankle.distanceTo(knee)-.225)<1e-6);
            assert.equal(ankle.y,.205);
          }
          assert.ok(finite(upper.matrixWorld.elements));
          const feet=actors.yeti.userData.feet;
          assert.equal(Math.min(...feet.map(foot=>foot.position.y)),0);
          if(reduced) assert.ok(feet.every(foot=>foot.position.z===0));
        }
      }
    }
  }
  console.log('Scene checks passed with Reduce Motion',reduced?'on':'off');
}
