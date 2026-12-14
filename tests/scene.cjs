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
    listeners:{}, addEventListener(type,listener){ this.listeners[type]=listener; },
    style:{}, classList:{toggle:noop}, focus:noop, setAttribute:noop, insertBefore:noop,
    clientWidth:390, clientHeight:844, setPointerCapture:noop,
    getContext:()=>drawing, getBoundingClientRect:()=>({width:390,height:844}), offsetHeight:320
  });
  const elements = new Map();
  const document = {createElement:element, addEventListener:noop, getElementById(id){
    if(!elements.has(id)) elements.set(id,element());
    return elements.get(id);
  }};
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
    return {G,V,S,scene,camera,yeti,rider,snow,trail,pts,startRun,step,render,jump,duck,hit,pause,resume,addEnt,startTrick,RAMP,DIFFS,
      caught,toMenu,looks(r,y){
        Object.assign(S.rider,r); Object.assign(S.yeti,y); applyLooks();
        return {rider,yeti};
      },thermal:window.FLY.thermal,custom(who){tab=who; setState('custom')}};
  })();`,env);
  game.setMotion = matches => motionChanged({matches});
  game.touch = (type,clientX,clientY,timeStamp) => document.getElementById('game').listeners['pointer'+type]({
    pointerType:'touch', pointerId:1, clientX, clientY, timeStamp
  });
  return game;
}

for(const reduced of [false,true]){
  const game=load(reduced);
  const {G,V,S,scene,camera,yeti,rider,trail,snow,pts,RAMP,DIFFS}=game;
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
  const previousDiff=S.diff;
  for(const [diff,{vMax}] of Object.entries(DIFFS)){
    S.diff=diff;
    for(const waxed of [false,true]){
      game.startRun();
      if(waxed) Object.assign(G,{dist:9000,speed:vMax*1.3,boost:3,nextRamp:9060,mile:Infinity});
      Object.assign(G,{nextThrow:Infinity,nextPower:Infinity,mercy:10});
      tick(.034);
      const ramp=G.ents.find(e=>e.kind==='ramp');
      assert.ok(ramp,'The first stretch should have a ramp');
      const lip=G.dist-ramp.z;
      Object.assign(G,{x:ramp.x,tx:ramp.x});
      const startGap=G.gap;
      let launched=false;
      for(let i=0;i<200;i++){
        tick(.034);
        for(const e of G.ents.filter(e=>!['ramp','flake'].includes(e.kind))){
          const offset=G.dist-e.z-lip;
          assert.ok(offset < -RAMP.length-2 || offset > G.dist-lip+4,'Ramp approach and landing must be clear');
        }
        if(G.jy>0) launched=true;
        if(launched && G.jy===0) break;
      }
      assert.ok(launched && G.jy===0 && G.gap>=startGap);
    }
  }
  S.diff=previousDiff;

  function placeRamp(x,z){
    game.startRun();
    Object.assign(G,{x,tx:x,nextRamp:Infinity,nextThrow:Infinity});
    return game.addEnt('ramp',0,z);
  }
  function rideRamp(x){
    const ramp=placeRamp(x,-6);
    let climbed=0;
    for(let i=0;i<45 && !ramp.done;i++){
      tick(); climbed=Math.max(climbed,G.rampHeight);
      if(G.rampHeight>0){
        const {deck}=rider.userData;
        const vertices=deck.geometry.attributes.position;
        const down=new THREE.Vector3(0,-1,0).transformDirection(rider.parent.matrixWorld);
        const origin=new THREE.Vector3();
        ray.far=3;
        let clearance=Infinity;
        for(let v=0;v<vertices.count;v++){
          deck.localToWorld(point.fromBufferAttribute(vertices,v));
          ray.set(origin.copy(point).addScaledVector(down,-2),down);
          const [surface]=ray.intersectObject(ramp.m.children[0]);
          clearance=Math.min(clearance,surface ? surface.distance-2 : rider.parent.worldToLocal(point).y);
        }
        assert.ok(clearance>.014 && clearance<.016,'Board should ride along the snow surface');
      }
    }
    assert.ok(ramp.done);
    return climbed;
  }
  function land(){
    for(let i=0;i<90 && G.jy>0;i++)tick();
    assert.equal(G.jy,0);
    assert.equal(G.trick,null);
  }

  assert.equal(rideRamp(2.1),0);
  assert.equal(G.vy,0,'Bypassing a ramp should keep the rider grounded');
  const manualLanding=placeRamp(0,-11);
  game.jump();
  for(let i=0;i<40 && G.vy!==0;i++) tick();
  assert.ok(G.jy===0 && G.rampHeight>0 && !manualLanding.done,'An ollie should be able to land on the ramp');
  for(let i=0;i<20 && !manualLanding.done;i++) tick();
  assert.ok(G.jy>0 && G.vy>10,'Landing on the approach should still allow a ramp launch');
  const jumpedLip=placeRamp(0,-.8);
  tick();
  assert.ok(G.rampHeight>0);
  game.jump();
  for(let i=0;i<10 && !jumpedLip.done;i++) tick();
  assert.ok(jumpedLip.done && G.jy>0 && G.vy<8,'Crossing the lip while airborne should keep the current jump');
  assert.ok(rideRamp(0)>.65 && G.jy>.9 && G.vy>10,'A grounded rider should climb and launch');
  assert.equal(game.startTrick('spin',-1),true);
  assert.equal(game.startTrick('grab'),false);
  tick(.03);
  assert.equal(rider.rotation.y===0,reduced);
  game.pause(); const trickTime=G.trick.elapsed; tick(); assert.equal(G.trick.elapsed,trickTime);
  game.resume(); land();
  assert.equal(G.flakes,3);
  tick(); assert.equal(G.flakes,3,'The landing bonus should only be awarded once');

  game.startRun();
  game.touch('down',190,550,0);
  game.touch('move',190,510,30);
  tick();
  game.touch('move',190,460,55);
  assert.equal(G.trick,null,'One upward swipe should only jump once');
  game.touch('up',190,460,60);
  game.touch('down',190,550,70);
  game.touch('move',190,500,100);
  game.touch('up',190,500,105);
  assert.equal(G.trick.kind,'grab');
  for(let i=0;i<8;i++) tick();
  const {deck,arms}=rider.userData;
  deck.worldToLocal(arms[1].mitten.getWorldPosition(point));
  assert.ok(point.distanceTo(new THREE.Vector3(.152,.104,-.24))<.055,'Grab should reach the board edge');
  land(); assert.equal(G.flakes,2);

  rideRamp(0);
  game.touch('down',190,540,0);
  game.touch('move',215,540,180);
  game.touch('move',245,540,340);
  assert.equal(G.trick,null,'Slow steering in the air should stay a steer');
  game.touch('move',310,540,380);
  game.touch('up',310,540,390);
  assert.equal(G.trick.kind,'spin');
  assert.equal(G.trick.dir,1);
  assert.ok(G.tx>0,'The spin gesture should also steer');
  land(); assert.equal(G.flakes,3);

  game.startRun(); game.jump(); tick();
  for(let i=0;i<50 && (G.jy>.3 || G.vy>0);i++)tick();
  assert.ok(G.jy>0 && G.vy<0);
  game.startTrick('spin'); land(); assert.equal(G.flakes,0,'An incomplete trick earns nothing');

  rideRamp(0); game.jump(); game.duck(); land(); assert.equal(G.flakes,0,'Fast-dropping cancels the trick');
  rideRamp(0); game.jump(); game.hit('soft');
  assert.equal(game.startTrick('spin'),false,'A hit cancels tricks for the rest of the jump');
  land(); assert.equal(G.flakes,0);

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
