// Customize: turning, tilting and zooming the character by hand, by button and by key.
const assert = require('node:assert/strict');
const {load,memoryStorage,THREE} = require('./harness.cjs');
const near = (a,b,m,by=1e-6) => assert.ok(Math.abs(a-b) <= by,`${m}: ${a} is not ${b}`);
const fresh = (o={}) => { const g = load({storage:memoryStorage(), saved:{tutorialSeen:true}, ...o}); g.openCustom(null); g.tick = (n=1) => { for(let i=0;i<n;i++){ g.step(1/60); g.render(); } }; g.tick(); return g; };
const drag = (g,x0,y0,x1,y1,t=0,ms=400) => { g.touch('down',x0,y0,t); for(let i=1;i<=8;i++){ g.touch('move',x0+(x1-x0)*i/8,y0+(y1-y0)*i/8,t+ms*i/8); g.tick(); } };
// Where a point on the character lands in the preview: 0 is the middle, 1 the top edge.
const seen = (g,y) => { g.camera.updateMatrixWorld(); return new THREE.Vector3(0,y,0).project(g.camera).y; };

{ // It turns by itself until touched, then follows the finger and stays where it is left.
  const g = fresh(), a = g.rider.rotation.y; g.tick(30); assert.notEqual(g.rider.rotation.y,a,'Turns by itself');
  const from = g.rider.rotation.y; g.touch('down',150,150,0); g.tick(5); near(g.rider.rotation.y,from,'Holding stops it without a jump',.02);
  g.touch('move',250,150,300); g.tick(20); assert.ok(g.rider.rotation.y > from+.8,'Follows the finger to the right');
  g.touch('move',250,150,900); g.touch('up',250,150,1000); g.tick(5); const rest = g.rider.rotation.y; g.tick(120); near(g.rider.rotation.y,rest,'Stays put after a slow release',.01);
}
{ // A flick glides on and stops. With Reduce Motion it stops at once.
  for(const reduced of [false,true]){ const g = fresh({reduced}); drag(g,100,150,220,150,0,80); g.touch('up',220,150,85); g.tick(reduced ? 1 : 3); const a = g.rider.rotation.y; g.tick(300); const b = g.rider.rotation.y; g.tick(60);
    if(reduced) near(b,a,'No glide'); else assert.ok(b > a+.2,'Glides'); near(g.rider.rotation.y,b,'Comes to rest',.01); }
}
{ // Up and down moves the view over the body, but never under the snow or past the head.
  const g = fresh(); drag(g,150,60,150,900,0); g.touch('up',150,900,2000); g.tick(60); const high = g.camera.position.y; assert.ok(high > 1.3,'Looks from above');
  drag(g,150,900,150,-900,3000); g.touch('up',150,-900,6000); g.tick(60); assert.ok(g.camera.position.y < high-.6 && g.camera.position.y > .3,'Looks from low, above the snow');
}
{ // The view button goes full body, head, boots and back. Each keeps its part in frame.
  for(const who of ['rider','yeti']){ const g = fresh(); g.$('tab-'+who).click(); g.tick(); const tall = who === 'rider' ? 1.3 : 3, base = g.camera.position.length();
    g.$('bView').click(); g.tick(90); assert.match(g.$('bView').attrs['aria-label'],/head/i); assert.ok(g.camera.position.length() < base*.9 || who === 'yeti'); assert.ok(Math.abs(seen(g,tall*.88)) < .8,`${who} head in frame ${seen(g,tall*.88)}`);
    g.$('bView').click(); g.tick(90); assert.match(g.$('bView').attrs['aria-label'],/boots|feet/i); assert.ok(g.camera.position.y > .35,'Above the snow'); assert.ok(Math.abs(seen(g,.12)) < .8,`${who} feet in frame ${seen(g,.12)}`);
    g.$('bView').click(); g.tick(120); near(g.camera.position.length(),base,'Full body again',.03); }
}
{ // Buttons and arrow keys turn it an eighth at a time; pinch zooms; a second finger lifting never makes it jump.
  const g = fresh(); g.$('bTurnR').click(); g.tick(90); const a = g.rider.rotation.y; g.$('bTurnR').click(); g.tick(90); near(g.rider.rotation.y-a,Math.PI/4,'An eighth right',.01); g.$('bTurnL').click(); g.tick(90); near(g.rider.rotation.y,a,'And back',.01);
  const cv = g.$('game').listeners, ev = (type,id,x,y,t) => cv['pointer'+type]({pointerType:'touch',pointerId:id,clientX:x,clientY:y,timeStamp:t}), far = g.camera.position.length();
  ev('down',1,150,150,0); ev('down',2,200,150,10); ev('move',1,60,150,100); ev('move',2,300,150,120); g.tick(60); assert.ok(g.camera.position.length() < far*.8,'Pinch zooms in');
  const yaw = g.rider.rotation.y; ev('up',2,300,150,300); ev('move',1,61,150,500); ev('up',1,61,150,800); g.tick(60); near(g.rider.rotation.y,yaw,'No jump',.05);
  assert.equal(g.G.state,'custom');
}
{ // Changing clothes keeps the view. Changing character, or coming back later, starts over. A run is untouched by any of it.
  const g = fresh(); g.$('bTurnR').click(); g.$('bView').click(); g.tick(90); const yaw = g.rider.rotation.y; g.looks({jacket:'#d94a7a'},{}); g.tick(); near(g.rider.rotation.y,yaw,'Same angle in new clothes');
  const zoomed = g.camera.position.length(); g.$('tab-yeti').click(); g.$('tab-rider').click(); g.tick(); assert.ok(g.camera.position.length() > zoomed*1.2,'New character, full view');
  assert.equal(g.$('twirl').hidden,false); g.touch('down',100,100,0); g.toMenu(); assert.equal(g.$('twirl').hidden,true); g.startRun(7); const tx = g.G.tx; g.touch('move',200,100,50); assert.equal(g.G.tx,tx,'A held drag never steers');
  g.touch('down',100,300,100); g.touch('move',160,300,200); assert.notEqual(g.G.tx,tx,'Steering still works');
}
console.log('Twirl checks passed');
