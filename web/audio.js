// Abominable Shredz • synthesized sound. No audio files: wind, carving, music and effects are all
// built from oscillators and one noise buffer. The game loop drives everything through update(), so the
// music stops with the loop and needs no timers. Without Web Audio every call does nothing.
window.FlyAudio = (() => {
  'use strict';
  let AC = null, out, sfxBus, musicBus, musicTone, echo, noise, wind, carve, muted = false, music = true;
  let nextStep = 0, stepNo = 0, playing = false, flakeRun = 0, flakeAt = -9;
  const hz = midi => 440*2**((midi-69)/12);
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));

  function build(){
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if(!Ctx) return false;
    AC = new Ctx();
    const limiter = AC.createDynamicsCompressor();
    limiter.threshold.value = -14; limiter.ratio.value = 6; limiter.connect(AC.destination);
    out = AC.createGain(); out.gain.value = .9; out.connect(limiter);
    sfxBus = AC.createGain(); sfxBus.connect(out);
    musicBus = AC.createGain(); musicBus.gain.value = 0; musicBus.connect(out);
    // The whole soundtrack passes one low-pass filter, which closes as the yeti does.
    musicTone = AC.createBiquadFilter(); musicTone.type = 'lowpass'; musicTone.frequency.value = 6000; musicTone.connect(musicBus);
    echo = AC.createDelay(1); echo.delayTime.value = .34;
    const back = AC.createGain(), wet = AC.createGain(); back.gain.value = .36; wet.gain.value = .4;
    echo.connect(back); back.connect(echo); echo.connect(wet); wet.connect(musicTone);
    noise = AC.createBuffer(1,AC.sampleRate*2,AC.sampleRate);
    const data = noise.getChannelData(0);
    for(let i=0;i<data.length;i++) data[i] = Math.random()*2-1;
    wind = bed('bandpass',400,.7); carve = bed('highpass',2600,.5);
    return true;
  }
  // A looping noise bed with its own filter and gain, silent until update() raises it.
  function bed(type,freq,q){
    const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    s.buffer = noise; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    s.connect(f); f.connect(g); g.connect(sfxBus); s.start(0,Math.random());
    return {f,g};
  }
  // iOS can leave the context 'interrupted' (not just 'suspended') after a call or backgrounding.
  function wake(){
    if(muted) return false;
    try{
      if(!AC && !build()) return false;
      if(AC.state !== 'running'){ const r = AC.resume(); if(r && r.catch) r.catch(() => {}); }
      return true;
    }catch(e){ return false; }
  }
  function env(g,t,vol,attack,dur){
    g.gain.setValueAtTime(.0001,t);
    g.gain.exponentialRampToValueAtTime(vol,t+attack);
    g.gain.exponentialRampToValueAtTime(.0001,t+Math.max(attack+.01,dur));
  }
  function osc(type,f,t,dur,vol,{to,attack=.004,bus=sfxBus,cut,detune=0}={}){
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(f,t); o.detune.value = detune;
    if(to) o.frequency.exponentialRampToValueAtTime(Math.max(20,to),t+dur);
    env(g,t,vol,attack,dur);
    if(cut){ const c = AC.createBiquadFilter(); c.type = 'lowpass'; c.frequency.value = cut; o.connect(c); c.connect(g); } else o.connect(g);
    g.connect(bus); o.start(t); o.stop(t+dur+.03);
    return g;
  }
  function hiss(t,dur,vol,type,f,{to,attack=.003,bus=sfxBus,q=.8}={}){
    const s = AC.createBufferSource(), c = AC.createBiquadFilter(), g = AC.createGain();
    s.buffer = noise; c.type = type; c.Q.value = q; c.frequency.setValueAtTime(f,t);
    if(to) c.frequency.exponentialRampToValueAtTime(to,t+dur);
    env(g,t,vol,attack,dur);
    s.connect(c); c.connect(g); g.connect(bus); s.start(t,Math.random()*1.5); s.stop(t+dur+.03);
  }
  let hushAt = -9;
  const fx = {
    jump(t){ hiss(t,.26,.16,'bandpass',700,{to:2600,attack:.02}); osc('triangle',250,t,.2,.1,{to:560}); },
    land(t,big){ osc('sine',big ? 135 : 120,t,big ? .28 : .18,big ? .46 : .32,{to:big ? 38 : 46}); hiss(t,big ? .32 : .22,big ? .28 : .2,'lowpass',big ? 2400 : 1800,{to:300}); },
    // A fast drop lands on snow alone.
    drop(t){ hiss(t,.2,.2,'lowpass',1600,{to:300}); },
    print(t){ osc('sine',95,t+.02,.3,.3,{to:40}); [0,7].forEach((s,i) => osc('triangle',hz(57+s),t+.05+i*.07,.3,.12)); },
    duck(t){ hiss(t,.2,.13,'bandpass',1900,{to:500,attack:.02}); },
    // Flakes taken in a row climb a pentatonic scale.
    flake(t){
      flakeRun = t-flakeAt < 1.1 ? flakeRun+1 : 0; flakeAt = t;
      const k = Math.min(flakeRun,14), f = hz(76+[0,2,4,7,9][k%5]+12*Math.floor(k/5));
      osc('sine',f,t,.2,.1); osc('sine',f*2,t+.03,.16,.045);
    },
    trick(t,n=1){ [0,4,7,12,16].slice(0,2+Math.min(3,n)).forEach((s,i) => osc('triangle',hz(69+s),t+i*.06,.32,.12)); },
    spin(t){ hiss(t,.34,.14,'bandpass',500,{to:3200,attack:.08,q:2}); },
    close(t,n=1){ hiss(t,.2,.24,'bandpass',3400,{to:700,attack:.03,q:1.6}); osc('sine',hz(74+Math.min(12,n*2)),t+.02,.16,.08); },
    hit(t){ osc('sine',150,t,.36,.5,{to:38}); hiss(t,.34,.42,'lowpass',2600,{to:220}); osc('sawtooth',92,t,.2,.12,{to:45,cut:700}); },
    smash(t){ hiss(t,.28,.34,'bandpass',1500,{to:350}); osc('square',190,t,.14,.09,{to:60,cut:900}); },
    // Detuned saws under a moving filter, with breath noise on top.
    roar(t){
      for(const [f,d] of [[88,-14],[91,9],[59,0]]) osc('sawtooth',f,t,1.05,.17,{to:f*.52,attack:.09,cut:620,detune:d});
      hiss(t,.95,.24,'bandpass',420,{to:210,attack:.12,q:1.3});
    },
    grunt(t){ for(const [d,f] of [[0,118],[.24,96]]){ osc('sawtooth',f,t+d,.2,.15,{to:f*.62,attack:.03,cut:520}); hiss(t+d,.16,.07,'bandpass',420,{attack:.03}); } },
    growl(t){ for(const f of [70,74]) osc('sawtooth',f,t,.6,.13,{to:44,attack:.08,cut:420}); hiss(t,.5,.1,'bandpass',300,{attack:.1}); },
    stomp(t,near=1){ osc('sine',72,t,.2,.05+.33*near,{to:32}); hiss(t,.12,.02+.09*near,'lowpass',420); },
    power(t){ [0,7,12].forEach((s,i) => osc('square',hz(64+s),t+i*.07,.2,.055,{cut:2600})); },
    ready(t){ [0,5,12].forEach((s,i) => osc('triangle',hz(72+s),t+i*.09,.3,.12)); },
    send(t){ osc('sawtooth',70,t,.7,.2,{to:420,attack:.05,cut:1700}); hiss(t,.9,.34,'bandpass',400,{to:4200,attack:.2}); osc('sine',62,t+.02,.6,.4,{to:30}); },
    warn(t){ osc('square',660,t,.1,.06,{cut:2400}); osc('square',660,t+.15,.1,.06,{cut:2400}); },
    best(t){ [0,4,7,12,7,12,16].forEach((s,i) => osc('triangle',hz(67+s),t+i*.085,.36,.12)); },
    bark(t){ for(const d of [0,.15]){ osc('sawtooth',430,t+d,.1,.13,{to:210,cut:1500}); hiss(t+d,.07,.09,'bandpass',900,{q:2}); } },
    // A few people up on the chairlift.
    laugh(t){ for(const [f,d,v] of [[310,.25,.06],[430,.36,.05],[240,.45,.06]]) for(let i=0;i<5;i++) osc('sawtooth',f*(1.18-i*.05),t+d+i*.15,.11,v*(1-i*.13),{to:f*.82,cut:1500,attack:.02}); },
    tick(t){ osc('triangle',560,t,.06,.07,{to:700}); }
  };
  function play(name,arg){ if(!wake()) return; try{ fx[name](AC.currentTime,arg); }catch(e){} }

  /* ---------- soundtrack ---------- */
  // Sixteen steps to a bar and one chord per bar. Each section has its own four chords ([root, third]).
  const m = 3, M = 4;
  const SONGS = {
    summit:   [[57,m],[53,M],[60,M],[55,M]],
    forest:   [[50,m],[58,M],[53,M],[60,M]],
    canyon:   [[52,m],[60,M],[50,M],[59,m]],
    resort:   [[60,M],[55,M],[57,m],[53,M]],
    avalanche:[[49,m],[57,M],[52,M],[56,m]],
    night:    [[54,m],[50,M],[57,M],[52,M]]
  };
  const ARP = [0,2,1,3,2,1,3,4,0,2,1,3,4,3,2,1], BASS = [1,0,0,1,0,0,1,0,1,0,0,1,0,1,1,0];
  function schedule(k,t,s,len){
    const song = SONGS[s.song] || SONGS.summit, bar = Math.floor(k/16), i = k%16, [root,third] = song[bar%4];
    const tones = [0,third,7,12,12+third], level = s.level, bus = musicTone;
    if(i === 0) for(const n of [0,third,7]) for(const d of [-7,7]) osc('sawtooth',hz(root+n),t,len*16.5,.022,{attack:.25,bus,cut:900,detune:d});
    if(level > 0 || i%2 === 0){
      const g = osc('triangle',hz(root+12+tones[ARP[(i+bar*3)%16]]+(s.boost ? 12 : 0)),t,.22,.05,{bus});
      g.connect(echo);
    }
    if(level >= 1){
      if(i%4 === 0){ osc('sine',145,t,.2,.36,{to:42,bus}); }
      if(BASS[i]) osc('sawtooth',hz(root-24+(i === 14 ? 12 : 0)),t,len*1.7,.16,{bus,cut:s.boost ? 900 : 420});
    }
    if(level >= 2 && i%2 === 1) hiss(t,.05,.045,'highpass',7500,{bus});
    if(level >= 2 && i%8 === 4){ hiss(t,.17,.17,'bandpass',1900,{bus}); osc('triangle',210,t,.09,.1,{to:130,bus}); }
    if(level >= 3 && bar%2 === 1 && [0,3,6,10,12].includes(i)) osc('square',hz(root+24+tones[(i+bar)%4]),t,.26,.03,{bus,cut:3000}).connect(echo);
    // A heartbeat takes over the low end when the yeti is on your tail.
    if(s.danger && (i%8 === 0 || i%8 === 2)) osc('sine',58,t,.16,i%8 ? .26 : .42,{to:36,bus:musicBus});
  }

  // Called every frame. s: {run, song, level 0..3, speed, slide 0..1, air, danger, boost, near 0..1}
  function update(s){
    if(!AC || muted) return;
    try{
      if(AC.state !== 'running') wake();
      const t = AC.currentTime, ease = (p,v,k=.09) => p.setTargetAtTime(v,t,k);
      const v = clamp(s.speed/50,0,1);
      ease(wind.g.gain,s.run ? .025+.12*v*v+(s.air ? .05 : 0)+(s.boost ? .07 : 0) : .012,.2);
      ease(wind.f.frequency,260+900*v+(s.air ? 350 : 0),.2);
      ease(carve.g.gain,s.run && !s.air ? .012+.13*clamp(s.slide,0,1) : 0,.05);
      ease(carve.f.frequency,3400-1500*clamp(s.slide,0,1));
      const on = s.run && music;
      ease(musicBus.gain,on ? (s.hush ? .44 : .62) : 0,on ? (s.hush ? .12 : t-hushAt < .5 ? .03 : .3) : .12);   // the music dips over a big ramp and is back on the landing
      if(s.hush) hushAt = t;
      ease(musicTone.frequency,s.boost ? 9000 : 6200-3900*clamp(s.near,0,1),.25);
      if(!on){ playing = false; return; }
      if(!playing || nextStep < t-.25){ if(!playing) stepNo = 0; playing = true; nextStep = t+.06; }
      const len = 60/(124+16*v)/4;
      while(nextStep < t+.14){ schedule(stepNo++,nextStep,s,len); nextStep += len; }
    }catch(e){}
  }
  return {
    play, update, wake,
    // Stops all sound while the loop is stopped (pause, background).
    sleep(){ playing = false; if(AC && AC.state === 'running'){ const r = AC.suspend(); if(r && r.catch) r.catch(() => {}); } },
    setMuted(v){ muted = !!v; if(muted) this.sleep(); },
    setMusic(v){ music = !!v; },
    get context(){ return AC; }, get output(){ return out; }
  };
})();
