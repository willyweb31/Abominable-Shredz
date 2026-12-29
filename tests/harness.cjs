// Loads web/index.html's game script into a Node VM with the real Three.js scene graph.
// The DOM, GPU, storage and the iOS bridge are stubbed. This does not measure frame time or shader output.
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

// A localStorage stand-in. Set failing to make every write throw, as a full or blocked store does.
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data, failing:false,
    getItem(k){ return data.has(k) ? data.get(k) : null; },
    setItem(k,v){ if(this.failing) throw new Error('QuotaExceededError'); data.set(k,String(v)); }
  };
}
// Records messages the page posts to the iOS shell.
function nativeBridge() {
  return { messages:[], postMessage(m){ this.messages.push(m); }, saves(){ return this.messages.filter(m => m.type === 'save'); } };
}

function load({reduced = false, saved, storage, native, search = '', navigator, model = !!process.env.MODEL, skins = model === true} = {}) {
  const noop = () => {};
  const drawing = new Proxy({}, {get: (_,key) => key.startsWith('create') ? () => ({addColorStop:noop}) : noop});
  const byId = new Map();
  const element = () => {
    const listeners = {}, attrs = {};
    return {
      listeners, attrs, children:[], hidden:false, disabled:false, textContent:'', innerHTML:'', _id:'',
      get id(){ return this._id; }, set id(v){ this._id = v; byId.set(v,this); },
      style:{setProperty(k,v){ this[k] = v; }},
      classList:{toggle:noop, add:noop, remove:noop},
      addEventListener(type,listener){ listeners[type] = listener; },
      setAttribute(k,v){ attrs[k] = String(v); }, getAttribute(k){ return k in attrs ? attrs[k] : null; },
      appendChild(child){ this.children.push(child); return child; },
      querySelectorAll:() => [], querySelector(){ return element(); },
      focus:noop, insertBefore:noop, setPointerCapture:noop,
      clientWidth:390, clientHeight:844, offsetHeight:320,
      getContext:() => drawing, getBoundingClientRect:() => ({width:390,height:844}),
      click(){ if(listeners.click) return listeners.click({}); }
    };
  };
  const document = {head:{asked:[], appendChild(tag){ this.asked.push(tag); }}, createElement:element, documentElement:element(), addEventListener:noop, getElementById(id){
    if(!byId.has(id)){ const e = element(); e.id = id; }
    return byId.get(id);
  }};
  let motionChanged;
  const matchMedia = () => ({matches:reduced, addEventListener(_, listener){ motionChanged = listener; }});
  const timers = [];
  const window = {matchMedia, addEventListener:noop, frames:0};
  if(saved !== undefined) window.__FLY_SAVED = saved;
  if(navigator) window.navigator = navigator;
  window.history = {replaced:null, replaceState(_,__,url){ this.replaced = url; }};
  if(native) window.webkit = {messageHandlers:{fly:native}};
  window.document = document;
  const env = vm.createContext({
    window, document, console, location:{search, pathname:'/web/'},
    THREE:{...THREE, WebGLRenderer:TestRenderer}, performance, requestAnimationFrame:() => { window.frames++; },
    setTimeout:f => timers.push(f), clearTimeout:noop, atob
  });
  if(storage) env.localStorage = storage;
  vm.runInContext(read('alpine.js'),env);
  vm.runInContext(read('sculpt.js'),env);
  if(model) vm.runInContext(typeof model === 'string' ? model : read('glacier.js'),env);   // off unless asked for, so the outfits built in code stay covered
  if(model === true) vm.runInContext(read('yeti.js'),env);
  if(skins) for(const f of fs.readdirSync(path.join(__dirname,'../web/skins'))) vm.runInContext(read('skins/'+f),env);   // the game would load each one when it is worn
  vm.runInContext(read('audio.js'),env);
  const source = read('index.html').split('<script>')[1].split('</script>')[0];
  // Exercise the game closure without starting the browser's animation loop.
  const game = vm.runInContext(source.slice(0,source.indexOf('const hot = window.'))+`
    load(); refreshMenu(); refreshMute();
    initGL(); wireSettings(); wire(); applyOpts(); refreshSettings(); resize(); S.muted=true;
    return {readDare,shareText,shareLink,PRINT,get dare(){ return dare; },get printMark(){ return printMark; },G,V,S,scene,camera,snow,trail,pts,RAMP,DIFFS,TRICKS,ITEMS,ITEM,LESSON_STEPS,LESSON_ITEMS,
      get rider(){ return rider; }, get yeti(){ return yeti; }, get preview(){ return preview; }, get tab(){ return tab; },
      openSettings,closeSettings,flipOpt,applyOpts,get RM(){ return RM; },startRun,step,render,updateHud,jump,duck,hit,pause,resume,spawnRow,addEnt,clearEnts,startTrick,caught,toMenu,endRun,settleRun,
      startPractice,retryStep,continueLesson,skipLesson,previewItem,dismissPreview,buy,openCustom,buildFields,nextItem,persist,
      sendIt,addFlow,goalAt,GOALS,settleGoals,readGoals,FLOW,SEND,CLOSE,ease,STORE,GC,PACK,PACKS,PET,get pet(){ return pet; },effective,lookOf,frameStats,recordFrame,keepPace,get quality(){ return quality; },finishTrick,frame,get packPreview(){ return packPreview; },
      sectionOf,sectionAt,secIndex,planAttack,launchAttack,startAttack,findEscape,MOVES,LANDMARKS,NUMS,VIEW,PALETTES,HALF,LANE_W,
      get mountain(){ return mountain; }, get world(){ return world; }, pose, yetiPose, geoCount:() => Object.keys(GEO).length, matCount:() => Object.keys(MAT).length, get strip(){ return strip; }, get ringMat(){ return ringMat; },
      looks(r,y){
        Object.assign(S.rider,r); Object.assign(S.yeti,y); applyLooks();
        return {rider,yeti};
      },thermal:window.FLY.thermal,custom(who){tab=who; buildFields(); setState('custom')}};
  })();`,env);
  game.$ = id => document.getElementById(id);
  game.window = window;
  game.flushTimers = () => { while(timers.length) timers.shift()(); };
  game.setMotion = matches => motionChanged({matches});
  game.touch = (type,clientX,clientY,timeStamp) => document.getElementById('game').listeners['pointer'+type]({
    pointerType:'touch', pointerId:1, clientX, clientY, timeStamp
  });
  return game;
}

module.exports = {THREE, load, memoryStorage, nativeBridge};
