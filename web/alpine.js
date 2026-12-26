// Abominable Shredz • offline scenery. Build the artwork once, then scroll the near field.
window.Alpine = (() => {
  'use strict';
  const TAU = Math.PI * 2;
  const color = c => new THREE.Color(c);
  const random = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function texture(w, h, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    paint(canvas.getContext('2d'), w, h);
    return new THREE.CanvasTexture(canvas);
  }
  // A soft white dot, fading along stops [[radius, alpha], ...]. Built from raw pixels because WebKit garbles the color of
  // nearly transparent canvas pixels, which showed up on iPhone as colored speckles in the snow and mist.
  function softDot(size, stops) {
    const data=new Uint8Array(size*size*4).fill(255);
    for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
      const d=Math.min(1,Math.hypot(x+.5-size/2,y+.5-size/2)/(size/2)), i=Math.max(1,stops.findIndex(q=>d<=q[0])), [a,b]=[stops[i-1],stops[i]];
      data[(y*size+x)*4+3]=Math.round(255*(a[1]+(b[1]-a[1])*(d-a[0])/(b[0]-a[0])));
    }
    const t=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
    t.magFilter=THREE.LinearFilter; t.minFilter=THREE.LinearMipmapLinearFilter; t.generateMipmaps=true; t.needsUpdate=true;
    return t;
  }

  // Value noise shared by the sky and snow shaders. per wraps the lattice so scrolling patterns repeat cleanly.
  const NOISE = `
    float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    float noise(vec2 p,float per){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
      vec2 a=vec2(i.x,mod(i.y,per)), b=vec2(i.x,mod(i.y+1.,per));
      return mix(mix(hash(a),hash(a+vec2(1.,0.)),f.x),mix(hash(b),hash(b+vec2(1.,0.)),f.x),f.y); }`;

  // The range is a real height field, eroded with ridged noise and seen from the middle of a full circle. Each column of the
  // texture walks outward and keeps whatever rises above the ground in front of it, so ridgelines, spurs, cliffs and valleys
  // overlap the way real ones do. Channels: sunlight, snow cover, forest, and distance (0 is open sky).
  // Four valleys face four headings, a quarter turn apart, so sections look up different ones.
  const RANGE = {w:4096, h:512, low:-.17, high:.33, turn:4.4, near:.9, far:10};
  function terrain(data) {
    const {w:W,h:H,low,high,turn,near,far}=RANGE, N=1024, L=far+.2, cell=2*L/N, field=new Float32Array(N*N), lattice=new Float32Array(65536), r=random(5501);
    for(let i=0;i<65536;i++) lattice[i]=r();
    const noise=(x,y)=>{ const i=Math.floor(x), j=Math.floor(y); let u=x-i, v=y-j; u=u*u*(3-2*u); v=v*v*(3-2*v);
      const a=(j&255)<<8, b=(j+1&255)<<8, k=i&255, l=i+1&255, p=lattice[a|k], q=lattice[b|k]; return p+(lattice[a|l]-p)*u+((q+(lattice[b|l]-q)*u)-(p+(lattice[a|l]-p)*u))*v; };
    const step=(a,b,x)=>{ x=Math.max(0,Math.min(1,(x-a)/(b-a))); return x*x*(3-2*x); };
    for(let j=0;j<N;j++) for(let i=0;i<N;i++) {
      const x=i*cell-L, y=j*cell-L, d=Math.hypot(x,y); if(d<near*.8 || d>L) continue;
      const wx=x+(noise(x*.8+9,y*.8)-.5)*.75, wy=y+(noise(x*.8,y*.8+31)-.5)*.75;
      let f=.36, amp=.56, keep=1, h=0;
      for(let o=0;o<7;o++) { let n=1-Math.abs(noise(wx*f+o*17.3+40,wy*f+o*9.1+40)*2-1); n*=n; h+=n*amp*keep; keep=Math.min(1,.18+n*1.35); f*=2.07; amp*=.5; }
      let u=(Math.atan2(x,y)/TAU*turn+turn)%1.1-.1; if(u>.55) u-=1.1;
      const open=Math.max(step(.015,.3,Math.abs(u+.05*Math.sin(d*1.9))),.46*step(4.8,9.6,d)), rise=step(1.2,7.4,d);
      field[j*N+i]=h*(.12+rise*(.42+1.62*open))*(1+.09*Math.max(0,d-6)/3)+open*step(1,3,d)*.05*d;
    }
    const at=(x,y)=>{ x=(x+L)/cell; y=(y+L)/cell; const i=x|0, j=y|0, u=x-i, v=y-j, k=j*N+i, a=field[k], b=field[k+N]; return a+(field[k+1]-a)*u+((b+(field[k+N+1]-b)*u)-(a+(field[k+1]-a)*u))*v; };
    const ratio=1.0062;
    for(let c=0;c<W;c++) {
      const a=c/W*TAU, sx=Math.sin(a), cy=Math.cos(a);
      let top=0, R=0, S=0, F=0, D=77, seen=false;
      for(let d=near;d<far;d*=ratio) {
        const x=sx*d, y=cy*d, h=at(x,y), e=.022*(1+d*.12);
        if((-.145+h/d+.02-low)/(high-low)*H<=top) { seen=false; continue; }
        // Slopes along the view and across it, so the sun keeps its place up the valley on every heading.
        const across=(at(x+cy*e,y-sx*e)-at(x-cy*e,y+sx*e))/(2*e), along=(at(x+sx*e,y+cy*e)-at(x-sx*e,y-cy*e))/(2*e);
        const steep=Math.hypot(across,along), grit=noise(x*9+60,y*9+60), wide=at(x+cy*.16,y-sx*.16)+at(x-cy*.16,y+sx*.16)+at(x+sx*.16,y+cy*.16)+at(x-sx*.16,y-cy*.16);
        const light=Math.max(0,Math.min(1,(.46-across*.62-along*.12)/Math.sqrt(1+steep*steep)*1.12+.16-Math.max(0,wide/4-h)*1.7+(grit-.5)*.1));
        const alt=h/(.55+d*.13), wood=step(.62,.34,alt+(grit-.5)*.34)*step(1.7,1.1,steep), snow=step(1.75,.98,steep+(grit-.5)*.75-alt*.12);
        // Conifers stand up as fine spikes where the forest crosses the skyline.
        const spike=wood>.4 ? (.35+.65*lattice[(c>>1)*7+((d*40)|0)*131&65535])*.016/(.55+d*.42) : 0, s=-.145+h/d+spike;
        const to=Math.min(H,Math.ceil((s-low)/(high-low)*H)), r1=light*255, s1=snow*(1-wood)*255, f1=wood*(170+85*grit), d1=(.3+.7*Math.min(1,(d-near)/(far-near)))*255;
        // Steep ground covers several rows at once: run smoothly from the last step to this one instead of smearing it.
        for(let v=top;v<to;v++) { const k=(v*W+c)*4, t=seen ? (v-top+1)/(to-top) : 1; data[k]=R+(r1-R)*t; data[k+1]=S+(s1-S)*t; data[k+2]=F+(f1-F)*t; data[k+3]=D+(d1-D)*t; }
        R=r1; S=s1; F=f1; D=d1; seen=true; top=Math.max(top,to);
      }
      for(let v=top;v<H;v++) { const k=(v*W+c)*4; data[k]=R; data[k+1]=S; data[k+2]=F; }   // sky keeps the ridge's color so edges blend cleanly
    }
  }
  function panorama(scene) {
    const data=new Uint8Array(RANGE.w*RANGE.h*4), map=new THREE.DataTexture(data,RANGE.w,RANGE.h,THREE.RGBAFormat);
    map.wrapS=THREE.RepeatWrapping; map.magFilter=THREE.LinearFilter; map.minFilter=THREE.LinearFilter;
    const u={map:{value:map}, time:{value:0}, gust:{value:0}, view:{value:new THREE.Vector3()}};
    for(const k of ['top','mid','low','sunC','rockA','rockB','snowA','snowB','hill','haze']) u[k]={value:color('#ffffff')};
    for(const k of ['stars','clouds','rays']) u[k]={value:0};
    scene.background=color('#6868b9');
    const backdrop=new THREE.Mesh(new THREE.PlaneGeometry(484,242),new THREE.ShaderMaterial({uniforms:u, depthWrite:false,
      vertexShader:'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader:`
      precision highp float;
      uniform sampler2D map; uniform vec3 top,mid,low,sunC,rockA,rockB,snowA,snowB,hill,haze,view;
      uniform float stars,clouds,rays,time,gust; varying vec2 vUv;
      ${NOISE}
      float fbm(vec2 p){ return noise(p,999.)*.5+noise(p*2.1+7.,999.)*.26+noise(p*4.3+3.,999.)*.14+noise(p*9.1,999.)*.07+noise(p*19.,999.)*.03; }
      vec4 range(vec2 p){ vec2 q=vec2(p.x/${RANGE.turn}+.0227,(p.y-(${RANGE.low}))/${RANGE.high-RANGE.low}); vec4 a=texture2D(map,vec2(q.x+view.x,q.y));
        if(view.z>.001) a=mix(a,texture2D(map,vec2(q.x+view.y,q.y)),view.z); return a; }
      void main(){
        vec2 p=vec2((vUv.x-.5)*2.2,(vUv.y-.32)*1.1), q=p-vec2(.132,.155);
        vec3 c=mix(low,mid,smoothstep(-.02,.3,p.y)); c=mix(c,top,smoothstep(.16,.62,p.y));
        c=mix(c,mix(haze,low,.35),.62*exp(-max(0.,p.y+.02)*9.));
        float d=length(q); vec2 dir=q/max(d,.001);
        if(stars>.01){ vec2 g=p*85., cell=floor(g), o=vec2(hash(cell),hash(cell+31.))*.7+.15; float h=hash(cell+77.);
          c+=stars*step(.86,h)*smoothstep(.13*h,.0,length(g-cell-o))*(.65+.35*sin(time*2.+h*90.))*smoothstep(.02,.2,p.y); }
        float beam=noise(dir*4.+time*.03,999.)*.6+noise(dir*9.-time*.04,999.)*.4;
        float halo=.3*exp(-d*5.)+.4*exp(-d*22.);
        c+=(1.-c*.6)*sunC*(halo*.8+rays*beam*beam*exp(-d*3.4)*.2);
        if(clouds>.01){
          // Long wind-combed cloud: warped so it frays, lit from the side the sun is on, with thinner cirrus above.
          vec2 e=vec2(p.x*2.6+time*.005,p.y*9.); e+=(noise(e*.9+4.,999.)-.5)*vec2(.9,.5); float n=fbm(e), l=clamp((n-fbm(e+normalize(vec2(-q.x,-q.y*3.)+.001)*-.32))*2.8+.5,0.,1.);
          float a=smoothstep(.62-clouds*.24,.86-clouds*.2,n)*smoothstep(.02,.16,p.y)*(1.-smoothstep(.5,.74,p.y));
          vec3 body=mix(mix(top,mid,.7),low,.25), lit=mix(sunC,vec3(1.),.45); c=mix(c,mix(body,lit,l*.75+.15+.3*exp(-d*4.)),a*.8);
          float wisp=smoothstep(.5,.95,noise(vec2(p.x*3.+p.y*4.-time*.004,p.y*26.-p.x*5.),999.)*.65+n*.5)*smoothstep(.2,.4,p.y); c=mix(c,mix(mid,vec3(1.),.6),wisp*.22*clouds); }
        c=mix(c,mix(sunC,vec3(1.),.8),smoothstep(.0295,.0255,d));
        vec4 m=range(p); float on=smoothstep(.1,.24,m.a), far=clamp((m.a-.3)/.7,0.,1.);
        if(on>.001){
          float grain=noise(p*vec2(420.,300.),9999.)-.5, crag=noise(vec2(p.x*210.+p.y*90.,p.y*85.-p.x*40.),9999.)-.5, chute=noise(vec2(p.x*330.+crag*3.,p.y*48.),9999.)-.5, near=1.-far*.75, bareRock=1.-m.g;
          // Broken faces: slanting beds, gullies that run straight down, and grit. Snow only gets the last two, faintly.
          float light=clamp(mix(.55,m.r,smoothstep(.12,.3,m.a))+near*(grain*(.12+.2*bareRock)+(crag*.62+chute*.34)*bareRock+chute*.09),0.,1.);
          vec3 rock=mix(rockA*.8,rockB,light*light*.9+.08), snow=mix(snowA*.92,snowB,smoothstep(.22,.8,light));
          vec3 land=mix(rock,snow,smoothstep(.36,.58,m.g+grain*.22+(crag*.42+chute*.5)*near)); land=mix(land,hill*(.5+.75*light)*(1.+grain*.5),smoothstep(.25,.6,m.b+grain*.3));
          // Air thickens with distance and pools in the valley floors.
          vec3 air=mix(haze,low,.35*far); float pool=exp(-max(0.,p.y+.075)*mix(24.,11.,far));
          float mist=pool*(.62+.5*noise(vec2(p.x*7.+time*.012,p.y*34.),999.));
          land=mix(land,air,clamp(.05+far*.5+mist*.62,0.,.94)); land+=sunC*exp(-d*6.)*.2*(.4+far);
          c=mix(c,land,on); }
        c=mix(c,haze,max(smoothstep(-.07,-.15,p.y),gust*.45*smoothstep(.3,0.,p.y)));
        gl_FragColor=vec4(c+(hash(gl_FragCoord.xy)-.5)/200.,1.);
      }`}));
    // The first draw builds the range, so code that never draws (the tests) does not pay for it.
    backdrop.onBeforeRender=()=>{ terrain(data); map.needsUpdate=true; backdrop.onBeforeRender=()=>{}; };
    backdrop.position.set(0,.18*242,-220);
    backdrop.renderOrder=-10;
    scene.add(backdrop);
    // A lit lodge and its village, far up the valley.
    const village=new THREE.Mesh(new THREE.PlaneGeometry(34,17),new THREE.MeshBasicMaterial({transparent:true,fog:false,depthWrite:false,
      map:texture(512,256,(c,w,h)=>{
        const house=(x,y,k,wall)=>{
          c.fillStyle=wall; c.fillRect(x-34*k,y-30*k,68*k,30*k);
          c.fillStyle='#f4f1ff'; c.beginPath(); c.moveTo(x-46*k,y-28*k); c.lineTo(x,y-66*k); c.lineTo(x+46*k,y-28*k); c.closePath(); c.fill();
          c.fillStyle='#fff0b8'; c.shadowColor='#ffb648'; c.shadowBlur=9*k;
          for(const i of [-1,0,1]) c.fillRect(x+i*20*k-6*k,y-21*k,12*k,13*k);
          c.fillRect(x-7*k,y-47*k,14*k,11*k); c.shadowBlur=0;
        };
        house(250,206,1.5,'#6d4436'); house(140,214,.8,'#7a4d3b'); house(352,216,.9,'#5f3e3c'); house(420,220,.55,'#7a4d3b'); house(86,220,.5,'#5f3e3c');
      })}));
    village.position.set(-13,-60,.3); village.scale.setScalar(.62); village.renderOrder=-9; backdrop.add(village);
    return {backdrop, u, village};
  }

  /* ---------- light ---------- */
  // One sun for everything: up the trail on the right, where the backdrop paints it and where shadows point away from.
  // Scenery colors are the plain surface; the light is added per vertex from the section's palette.
  const LIT = {dir:{value:new THREE.Vector3(8,9,-6).normalize()}, sun:{value:color('#ffffff')}, sky:{value:color('#ffffff')}, bounce:{value:color('#ffffff')}, ground:{value:color('#ffffff')}, top:{value:1}};
  const LIGHTS = `uniform vec3 uSunV,uSunL,uSkyL,uBounceL;
    vec3 worldNormal(){ vec3 n=normal;
      #ifdef USE_INSTANCING
        n=mat3(instanceMatrix)*n;
      #endif
      return normalize(mat3(modelMatrix)*n+vec3(0.,1e-5,0.)); }
    vec3 lightOn(vec3 n){ return mix(uBounceL,uSkyL,.5+.5*n.y)+uSunL*max(dot(n,uSunV),0.)+uSkyL*.2*max(dot(n,vec3(-.38,.3,.87)),0.); }
    `;
  const lights = s => Object.assign(s.uniforms,{uSunV:LIT.dir,uSunL:LIT.sun,uSkyL:LIT.sky,uBounceL:LIT.bounce});
  function scenic(options={}) {
    const m=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,...options});
    m.onBeforeCompile=s=>{ lights(s);
      s.vertexShader='varying vec3 vGrain;\n'+LIGHTS+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n vColor.rgb*=lightOn(worldNormal()); vGrain=position;');
      // Weathering: broad stains and fine grit, fixed to the object, so rock, ice and timber are never one flat color.
      s.fragmentShader=`uniform float uTop; varying vec3 vGrain;\n${NOISE}\n`+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        { vec2 a=vec2(vGrain.x+vGrain.z*.73,vGrain.y+vGrain.z*.31); float pale=smoothstep(.55,.8,min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b))/max(.05,uTop));
          float n=noise(a*vec2(2.1,1.3)+9.,999.)*.4+noise(a*vec2(9.,5.)+3.,999.)*.35+noise(a*vec2(31.,13.)+1.,999.)*.25, seam=1.-smoothstep(0.,.07,abs(noise(a*vec2(3.7,1.9)+n,999.)-.5)); diffuseColor.rgb*=mix((.62+.76*n)*(1.-.22*seam),.94+.1*n,pale); }`);
      s.uniforms.uTop=LIT.top; };
    m.customProgramCacheKey=()=>'scenic';
    return m;
  }

  /* ---------- model kit ---------- */
  // Everything beside the trail is built from these parts into one mesh per model: plain colors and normals, lit by scenic().
  function kit() {
    const pos=[], nor=[], col=[], A=new THREE.Vector3(), B=new THREE.Vector3(), N=new THREE.Vector3();
    const lit=(c,n)=>({c:[c.r,c.g,c.b],n:[n.x,n.y,n.z]});
    const api={
      raw(a,b,c,ca,cb=ca,cc=ca){
        pos.push(...a,...b,...c); let face=null;
        for(const t of [ca,cb,cc]) {
          col.push(...(t.isColor ? [t.r,t.g,t.b] : t.c));
          if(!t.n && !face) { A.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]); B.set(c[0]-a[0],c[1]-a[1],c[2]-a[2]); face=A.cross(B).normalize().toArray(); }
          nor.push(...(t.n || face));
        }
      },
      // A flat-shaded triangle. Points run counterclockwise seen from outside.
      tri(a,b,c,tint){
        A.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]); B.set(c[0]-a[0],c[1]-a[1],c[2]-a[2]); N.crossVectors(A,B).normalize();
        api.raw(a,b,c,lit(typeof tint==='function' ? tint(N) : color(tint),N));
      },
      quad(a,b,c,d,tint){ api.tri(a,b,c,tint); api.tri(a,c,d,tint); },
      tube(a,b,ra,rb,tint,{seg=7,cap='',snow=0}={}){
        const p=new THREE.Vector3(...a), q=new THREE.Vector3(...b), axis=q.clone().sub(p).normalize();
        const u=new THREE.Vector3(Math.abs(axis.y)>.9 ? 1 : 0,Math.abs(axis.y)>.9 ? 0 : 1,0).cross(axis).normalize(), v=axis.clone().cross(u);
        const at=(o,rad,j)=>{ const t=TAU*j/seg, n=u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v,Math.sin(t)); return {n,p:o.clone().addScaledVector(n,rad).toArray()}; };
        const c=color(tint), white=color('#ffffff'), paint=n=>lit(snow && n.y>1-snow ? white : c,n);
        for(let j=0;j<seg;j++){
          const k=at(p,ra,j), l=at(p,ra,j+1), m=at(q,rb,j), o=at(q,rb,j+1);
          api.raw(k.p,l.p,o.p,paint(k.n),paint(l.n),paint(o.n));
          if(rb>0) api.raw(k.p,o.p,m.p,paint(k.n),paint(o.n),paint(m.n));
          if(cap){ api.tri(a,l.p,k.p,cap); if(rb>0) api.tri(b,m.p,o.p,cap); }
        }
      },
      // An ellipsoid. rough pushes points in and out; snow is how far down from the top the snow reaches.
      ball(x,y,z,rx,ry,rz,tint,{ws=10,hs=6,rough=0,snow=0,seed=1,flat=false}={}){
        const r=random(seed*97+13), pts=[], c=color(tint), white=color('#ffffff');
        for(let i=0;i<=hs;i++){ const row=[]; for(let j=0;j<ws;j++){
          const f=Math.PI*i/hs, t=TAU*(j+(i%2)*.5)/ws, k=1+(i && i<hs ? (r()-.5)*rough : 0);
          row.push([x+Math.sin(f)*Math.cos(t)*rx*k,y+Math.cos(f)*ry*k,z+Math.sin(f)*Math.sin(t)*rz*k]); } pts.push(row); }
        const normal=q=>new THREE.Vector3((q[0]-x)/rx/rx,(q[1]-y)/ry/ry,(q[2]-z)/rz/rz).normalize();
        const paint=n=>snow && n.y>1-snow ? white : c;
        const face=(a,b,d)=>{ if(flat) api.tri(a,b,d,paint); else { const [i,j,k]=[a,b,d].map(normal); api.raw(a,b,d,lit(paint(i),i),lit(paint(j),j),lit(paint(k),k)); } };
        for(let i=0;i<hs;i++) for(let j=0;j<ws;j++){
          const k=(j+1)%ws, odd=i%2, a=pts[i][j], b=pts[i][k], d=pts[i+1][j], e=pts[i+1][k];
          if(odd){ if(i) face(a,b,e); if(i<hs-1) face(a,e,d); } else { if(i) face(a,b,d); if(i<hs-1) face(b,e,d); }
        }
      },
      box(w,h,d,x,y,z,tint,rz=0,ry=0){
        const g=new THREE.BoxGeometry(w,h,d).toNonIndexed(); if(rz) g.rotateZ(rz); if(ry) g.rotateY(ry); g.translate(x,y,z);
        const q=g.attributes.position; for(let i=0;i<q.count;i+=3) api.tri(...[0,1,2].map(k=>[q.getX(i+k),q.getY(i+k),q.getZ(i+k)]),tint);
      },
      build(){
        const g=new THREE.BufferGeometry();
        g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
        g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));
        g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
        const uv=new Float32Array(pos.length/3*2); for(let i=0;i<uv.length;i+=2) { uv[i]=SOLID[0]; uv[i+1]=SOLID[1]; }
        g.setAttribute('uv',new THREE.BufferAttribute(uv,2)); g.computeBoundingSphere();
        return g;
      }
    };
    return api;
  }

  /* ---------- trees ---------- */
  // Boughs are painted once: red is needle brightness, green is lying snow, alpha is the cut-out. The left half is a dusted
  // bough and the right half a loaded one. The strip along the bottom is solid, for bark and for far trees.
  const SOLID = [.25,.03];
  const boughs = () => { const t=texture(1024,1024,(c,w,h)=>{
    const r=random(2203); c.clearRect(0,0,w,h); c.scale(2,2); w/=2; h/=2; c.lineCap='round';
    for(let side=0;side<2;side++) {
      const cx=128+side*256, long=430, twigs=[];
      for(let i=0;i<34;i++) for(const s of [-1,1]) {
        const t=(i+r()*.8)/34, y=4+t*long*.93, shape=Math.sin(Math.PI*Math.min(1,.16+t*.84))**.75, len=(22+94*shape)*(.6+r()*.56)*(1-t*.25);
        twigs.push([cx+(r()-.5)*5,y,cx+s*len*.92,Math.min(444,y+len*(.36+r()*.42)),len]);
      }
      const needle=(x,y,a,l)=>{ const v=Math.round(70+r()*r()*185); c.strokeStyle=`rgb(${v},0,0)`; c.beginPath(); c.moveTo(x,y); c.lineTo(x+Math.cos(a)*l,y+Math.sin(a)*l); c.stroke(); };
      c.strokeStyle='rgb(60,0,0)'; c.lineWidth=5; c.beginPath(); c.moveTo(cx,0); c.lineTo(cx,long); c.stroke();
      for(const [x,y,u,v,len] of twigs) { const a=Math.atan2(v-y,u-x), n=Math.round(len/1.9);
        c.lineWidth=2.2; c.strokeStyle='rgb(58,0,0)'; c.beginPath(); c.moveTo(x,y); c.lineTo(u,v); c.stroke(); c.lineWidth=1.5;
        for(let k=0;k<n;k++) { const t=k/n, px=x+(u-x)*t, py=y+(v-y)*t, l=(9+r()*7)*(1-t*.4); needle(px,py,a+.6+r()*.5,l); needle(px,py,a-.6-r()*.5,l); if(k%2) needle(px,py,a+(r()-.5)*.6,l*1.15); } }
      for(let k=0;k<90;k++) needle(cx+(r()-.5)*8,long*(.5+.5*r()),Math.PI/2+(r()-.5)*1.6,13);
      // Snow lies along the upper side of each twig in soft lumps, lit on top and shaded underneath, with needles showing between.
      // Dusted boughs carry only grains of it.
      for(const [x,y,u,v,len] of twigs) { const a=Math.atan2(v-y,u-x), at=(t,q)=>[x+(u-x)*t+(r()-.5)*q,y+(v-y)*t+(r()-.5)*q];
        if(side) { const pads=Math.round(len/9); for(let k=0;k<pads;k++) { if(r()>.86) continue; const t=(k+r())/pads, rad=(5.5+r()*7.5)*(1-t*.45), [px,py]=at(t*.94,5), g=c.createRadialGradient(px-rad*.2,py-rad*.4,0,px,py,rad*1.3), v=Math.round(222+r()*33);
            g.addColorStop(0,`rgb(${v},255,0)`); g.addColorStop(.6,`rgb(${v-26},255,0)`); g.addColorStop(1,'rgb(118,255,0)'); c.fillStyle=g; c.beginPath(); c.ellipse(px,py,rad*1.25,rad*.82,a,0,TAU); c.fill(); } }
        for(let k=0;k<len*(side ? .5 : .55);k++) { const [px,py]=at(r(),side ? 13 : 8), rad=.7+r()*r()*2.4; c.fillStyle=`rgb(${Math.round(205+r()*50)},255,0)`; c.beginPath(); c.arc(px,py-1.5,rad,0,TAU); c.fill(); } }
      if(side) for(let k=0;k<34;k++) { const px=cx+(r()-.5)*22, py=6+k*11.6, rad=8+r()*7, g=c.createRadialGradient(px-2,py-4,0,px,py,rad*1.2); g.addColorStop(0,'rgb(255,255,0)'); g.addColorStop(1,'rgb(172,255,0)'); c.fillStyle=g; c.beginPath(); c.ellipse(px,py,rad*1.2,rad*.8,0,0,TAU); c.fill(); }
      // A few needles stand proud of the snow.
      if(side) { c.lineWidth=1.4; for(let k=0;k<420;k++) { const q=twigs[Math.floor(r()*twigs.length)], t=r(), a=Math.atan2(q[3]-q[1],q[2]-q[0]); needle(q[0]+(q[2]-q[0])*t,q[1]+(q[3]-q[1])*t,a+(r()<.5 ? .8 : -.8),8+r()*6); } }
    }
    c.clearRect(0,450,w,h-450); c.fillStyle='rgb(255,0,0)'; c.fillRect(0,462,w,h-462);
  }); t.anisotropy=4; return t; };

  function flora() {
    const pos=[], nor=[], col=[], uv=[], k=kit(), side=new THREE.Vector3(), n=new THREE.Vector3();
    const api={
      kit:k,
      // A bough leaves the trunk at from, heads along yaw and sags. Its two halves hang from the stem like a ridge tent,
      // so it has depth from every angle. drop is how far the middle and the tip fall, as a share of its length.
      bough(from,yaw,len,wide,[drop1,drop2],tint,loaded,shade=.5) {
        const dx=Math.cos(yaw), dz=Math.sin(yaw), rows=[]; side.set(-dz,0,dx);
        for(let i=0;i<3;i++) { const t=i/2, y=from[1]+len*(i===1 ? drop1 : i ? drop2 : 0), row=[];
          for(let j=-1;j<2;j++) { const hang=j ? wide*(.62-.12*i) : 0, half=wide*(.86-.1*i)*j;
            n.set(dx*(.35+t*.5)+side.x*j*.55,.72-t*.16,dz*(.35+t*.5)+side.z*j*.55).normalize();
            const dark=shade+(1-shade)*Math.min(1,t*1.15+Math.abs(j)*.1); row.push({p:[from[0]+dx*len*t+side.x*half,y-hang,from[2]+dz*len*t+side.z*half],n:n.toArray(),c:[tint.r*dark,tint.g*dark,tint.b*dark],u:[(loaded ? .75 : .25)+j*.235,.995-t*.86]}); }
          rows.push(row); }
        for(let i=0;i<2;i++) for(let j=0;j<2;j++) { const a=rows[i][j], b=rows[i][j+1], c=rows[i+1][j], d=rows[i+1][j+1];
          for(const v of j ? [a,b,c,b,d,c] : [a,b,d,a,d,c]) { pos.push(...v.p); nor.push(...v.n); col.push(...v.c); uv.push(...v.u); } }
      },
      build() {
        const g=k.build(), join=(name,extra,size)=>{ const old=g.attributes[name].array, all=new Float32Array(old.length+extra.length); all.set(old); all.set(extra,old.length); g.setAttribute(name,new THREE.BufferAttribute(all,size)); };
        join('position',pos,3); join('normal',nor,3); join('color',col,3); join('uv',uv,2); g.computeBoundingSphere(); return g;
      }
    };
    return api;
  }
  // Whorls of boughs up a trunk. form shapes the crown: spire (spruce and fir), dome (young and bushy) or pine (a bare trunk
  // under lifted, uneven clumps). snow is the share of loaded boughs. Each tree also has a light solid copy for the distance.
  function conifer(seed,{h,r:wide,whorls=10,per=7,green:hue,trunk='#5d4437',tr=.14,snow=.4,form='spire',bare=.1,lean=0,gap=.08,sag=1}) {
    const r=random(seed), f=flora(), k=f.kit, base=color(hue).lerp(color('#22342b'),.5), warm=color('#6f7440'), bend=y=>lean*Math.pow(Math.max(0,y/h),1.6);
    const crown=t=>form==='dome' ? Math.pow(Math.max(0,1-t*t),.62)*.96+.04 : form==='pine' ? .5+.5*Math.sin(Math.PI*Math.min(1,.22+t*.76)) : Math.pow(1-t,.82)*.9+.13;
    for(let i=0;i<3;i++) k.tube([bend(h*i*.3),h*i*.3-.15,0],[bend(h*(i+1)*.3),h*(i+1)*.3-.15,0],tr*(1-i*.28),tr*(1-(i+1)*.28),trunk,{seg:7});
    k.tube([bend(h*.78),h*.78,0],[bend(h),h,0],tr*.2,.008,trunk,{seg:4});
    // Shadowed heart, so daylight never shows straight through a dense tree.
    if(form!=='pine') { const deep='#'+base.clone().multiplyScalar(.55).getHexString(); k.tube([bend(h*.2),h*(bare+.05),0],[bend(h*.72),h*.72,0],wide*(form==='dome' ? .3 : .15),.03,deep,{seg:6}); }
    // Inner boughs hang close to the trunk and hide it, in shade.
    for(let i=0;i<4;i++) { const t=.02+i*.2, y=h*(bare+(1-bare)*t)+h*.13; for(let j=0;j<5;j++) f.bough([bend(y),y,0],j*TAU/5+i*.6,wide*crown(t)*.42,wide*crown(t)*.46,[-.75,-1.5],base,false,.62); }
    whorls=Math.round(whorls*1.3); per=Math.round(per*1.12);
    for(let i=0;i<whorls;i++) {
      const t=(i+r()*.9)/whorls, y=h*(bare+(.965-bare)*Math.pow(t,.94)), n=Math.max(5,Math.round(per*(1-t*.3)));
      for(let j=0;j<n;j++) {
        const yaw=j*TAU/n+i*2.4+(r()-.5)*.9, missing=r()<gap, wind=lean ? 1+.42*Math.cos(yaw) : 1;
        const len=Math.max(.16,wide*crown(t)*(.58+r()*.58)*wind*(missing ? .4 : 1)), heavy=r()<snow*(1.12-.4*Math.abs(t-.5));
        const lift=form==='pine' ? .16 : .2*t, fall=sag*(heavy ? 1.3 : 1);
        const tint=base.clone().multiplyScalar(1.05+r()*.5+t*.16).lerp(warm,r()*.17);
        f.bough([bend(y)+Math.cos(yaw)*tr*.4,y+(r()-.5)*h*.03,Math.sin(yaw)*tr*.4],yaw,len,.1+len*(form==='pine' ? .44 : .35),[lift-.13*fall,lift*1.2-.42*fall+(form==='spire' ? .07 : 0)],tint,heavy,.46+.2*t);
      }
    }
    return {near:f.build(), base};
  }
  // Bare trees: crooked limbs that fork, with snow lying along the top of the thicker ones.
  function bare(seed,{h,tr,bark,marks='',snow=0,crook=.3,limbs=9,twig=bark}) {
    const r=random(seed), k=kit(), stem=[[0,-.1,0]];
    for(let i=1;i<=5;i++) stem.push([stem[i-1][0]+(r()-.5)*crook,h*i/5,(r()-.5)*crook*.6]);
    const along=t=>{ const q=Math.min(4,Math.floor(t*5)), f=t*5-q; return stem[q].map((v,i)=>v+(stem[q+1][i]-v)*f); };
    for(let i=0;i<5;i++) k.tube(stem[i],stem[i+1],tr*(1-i*.17),tr*(1-(i+1)*.17)+.008,bark,{seg:7});
    if(marks) for(let i=0;i<13;i++) { const t=.05+i*.07, a=along(t), rad=tr*(1-t*.85)+.012; k.box(rad*1.5,.035+r()*.03,rad*1.5,a[0]+(r()-.5)*.03,a[1],a[2]+.012,marks,(r()-.5)*.3,r()*3); }
    const limb=(a,yaw,up,len,rad,depth)=>{
      const mid=[a[0]+Math.cos(yaw)*len*.55,a[1]+up*len*.45,a[2]+Math.sin(yaw)*len*.55];
      const yaw2=yaw+(r()-.5)*1.1, end=[mid[0]+Math.cos(yaw2)*len*.45,mid[1]+up*len*(.4+r()*.5),mid[2]+Math.sin(yaw2)*len*.45];
      k.tube(a,mid,rad,rad*.7,twig,{seg:4}); k.tube(mid,end,rad*.7,.006,twig,{seg:3});
      if(snow && rad>.02) { const lift=q=>[q[0],q[1]+rad*.7,q[2]]; k.tube(lift(a),lift(mid),rad*.8,rad*.6,'#f4f6ff',{seg:4}); }
      if(depth) for(const s of [-1,1]) limb(mid,yaw+s*(.5+r()*.6),up*.9+.15,len*(.4+r()*.2),rad*.5,depth-1);
    };
    for(let i=0;i<limbs;i++) { const t=.34+.62*i/limbs; limb(along(t),i*2.4+r()*.8,.35+r()*.75,h*(.36-.22*t)*(.8+r()*.4),tr*(.46-.24*t),i<limbs*.7 ? 1 : 0); }
    return {near:k.build()};
  }
  // Sixteen trees from eight designs. Instances also vary in height, width, lean and turn.
  const TREES = [
    ()=>conifer(311,{h:3.8,r:1.16,whorls:13,green:'#397655',snow:.24}),                                             // 0 spruce, light snow
    ()=>conifer(338,{h:4,r:1.12,whorls:13,green:'#366d6a',snow:.55}),                                               // 1 blue spruce
    ()=>conifer(365,{h:3.9,r:1.12,whorls:8,per:6,green:'#4a7f45',snow:.12,form:'pine',bare:.3,tr:.12,trunk:'#7a5238',gap:.16}), // 2 Scots pine
    ()=>conifer(392,{h:3.7,r:1.24,whorls:9,green:'#335f58',snow:1,sag:1.35}),                                       // 3 heavy snow, almost buried
    ()=>conifer(419,{h:4,r:1.2,whorls:10,green:'#2d5c58',snow:.84,sag:1.25}),                                       // 4 heavy snow
    ()=>conifer(446,{h:5.1,r:.8,whorls:17,per:6,green:'#306455',snow:.34,trunk:'#4a3b3c',sag:1.2}),                 // 5 subalpine fir
    ()=>conifer(473,{h:4.9,r:.78,whorls:13,per:6,green:'#5d7f74',snow:.76,trunk:'#6b6261',sag:1.25}),               // 6 frosted fir
    ()=>conifer(500,{h:2.3,r:1.2,whorls:7,green:'#5b8a48',snow:.18,form:'dome',bare:.04,trunk:'#7a5238'}),          // 7 young pine
    ()=>conifer(527,{h:2.5,r:1.18,whorls:7,green:'#3c7a55',snow:.5,form:'dome',bare:.04,trunk:'#74493a'}),          // 8 young spruce, medium snow
    ()=>conifer(554,{h:5.8,r:1.62,whorls:18,per:8,green:'#356b4c',snow:.2,tr:.27}),                                 // 9 old spruce
    ()=>conifer(581,{h:6.2,r:1.6,whorls:14,per:8,green:'#31605a',snow:.46,tr:.27,form:'pine',bare:.24,trunk:'#57403a',gap:.12}), // 10 old pine
    ()=>conifer(608,{h:3.8,r:1.02,whorls:10,per:6,green:'#44716d',snow:.6,lean:.85,gap:.24,trunk:'#6b6261'}),       // 11 windblown
    ()=>bare(635,{h:3.5,tr:.17,bark:'#7a6f78',snow:1,crook:.55}),                                       // 12 dead, gray with snow
    ()=>bare(662,{h:3.9,tr:.19,bark:'#54403c',crook:.7,limbs:10}),                                      // 13 dead, dark and twisted
    ()=>bare(689,{h:4.2,tr:.1,bark:'#e6e0d8',marks:'#2c2838',twig:'#7d675c',crook:.16,limbs:12}),       // 14 birch
    ()=>bare(716,{h:4,tr:.1,bark:'#e4dfda',marks:'#2c2838',twig:'#8d7c76',snow:1,crook:.2,limbs:11})    // 15 birch, light snow
  ];
  // Which trees grow in each section. Repeats make a tree more common.
  const FORESTS = {
    summit:[0,0,2,2,7,8,1,14,4], forest:[5,5,9,0,1,10,5,8,9,15], canyon:[4,3,6,11,6,11], resort:[2,2,7,0,8,14,1],
    avalanche:[4,3,11,12,6,13], night:[10,10,12,13,4,3,5]
  };

  // A stand of tapering boughs, blurred, so shade on the snow has the tree's outline and soft edges.
  function shadeMap() {
    return texture(128,128,(c,w,h)=>{
      const r=random(77); c.filter='blur(3px)';
      for(let i=0;i<46;i++) { const t=i/46, y=118-t*108, half=(6+44*Math.sin(Math.PI*Math.min(1,.2+t*.8))**.9*(.6+r()*.5))*(1-t*.25); c.fillStyle=`rgba(255,255,255,${.6-.36*t})`; c.beginPath(); c.ellipse(64+(r()-.5)*9,128-y,half*.92,7,(r()-.5)*.5,0,TAU); c.fill(); }
      const g=c.createRadialGradient(64,8,0,64,8,30); g.addColorStop(0,'rgba(255,255,255,.8)'); g.addColorStop(1,'rgba(255,255,255,0)'); c.fillStyle=g; c.fillRect(0,0,w,60);
    });
  }

  // Snow is lit from its own relief. Everything is laid out in course metres (x across, y along, wrapping every 150), so
  // nothing swims: rolling drifts, wind-cut ripples and loose powder off the piste, and worn corduroy, old tracks and
  // scraped patches on it. bumps returns height and its slope, which tilts the normal toward or away from the sun.
  const SNOW = {offset:{value:0}, time:{value:0}, sun:{value:color('#ffffff')}, shade:{value:color('#a9b2ea')}, glint:{value:color('#ffffff')}, wind:{value:0}, fine:{value:1}};
  function snowMaterial(flat) {
    const m=new THREE.MeshBasicMaterial({side:flat ? THREE.FrontSide : THREE.DoubleSide});
    m.extensions={derivatives:true};
    m.onBeforeCompile=s=>{
      Object.assign(s.uniforms,{uOffset:SNOW.offset,uTime:SNOW.time,uLit:SNOW.sun,uShade:SNOW.shade,uGlint:SNOW.glint,uWind:SNOW.wind,uFine:SNOW.fine,uSunV:LIT.dir});
      s.vertexShader='varying vec3 vSnow,vEye,vUp; varying float vFar;\n'+s.vertexShader.replace('#include <project_vertex>',
        `#include <project_vertex>
        vFar=-mvPosition.z; vSnow=${flat ? 'vec3(position.x,position.y+86.,0.)' : 'vec3(position.x,136.-position.z,position.y)'};
        vEye=cameraPosition-(modelMatrix*vec4(position,1.)).xyz; vUp=${flat ? 'vec3(0.,1.,0.)' : 'normal'};`);
      s.fragmentShader=`uniform float uOffset,uTime,uWind,uFine; uniform vec3 uLit,uShade,uGlint,uSunV; varying vec3 vSnow,vEye,vUp; varying float vFar;
        ${NOISE}
        vec3 bumps(vec2 p,float per){ vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f),d=6.*f*(1.-f); float y=mod(i.y,per), z=mod(i.y+1.,per);
          float a=hash(vec2(i.x,y)),b=hash(vec2(i.x+1.,y)),c=hash(vec2(i.x,z)),e=hash(vec2(i.x+1.,z)); return vec3(mix(mix(a,b,u.x),mix(c,e,u.x),u.y),d.x*mix(b-a,e-c,u.y),d.y*mix(c-a,e-b,u.x)); }
        // One old line down the piste: a shallow groove with a lip, worn away in places.
        vec2 line(vec2 g,vec3 k,float w){ float a=g.y*.0418879, x=(g.x-k.x-k.y*sin(a*2.+k.z)-.5*sin(a*5.+k.z*3.))/w, e=exp(-x*x); return vec2(-2.*x*e*(1.6-x*x),e); }
        `+s.fragmentShader.replace('#include <fog_fragment>',`
        vec2 g=vec2(vSnow.x,${flat ? 'vSnow.y+uOffset' : 'vSnow.y'}); g.y=mod(g.y,150.);
        float px=max(length(fwidth(vSnow.xy)),.002), wide=abs(g.x), near=smoothstep(34.,6.,vFar);
        vec3 roll=bumps(g*vec2(.23,.16)+3.,24.), mid=bumps(g*vec2(.9,.48)+roll.x*1.4,72.);
        float piste=smoothstep(5.9,4.7,wide+(mid.x-.5)*1.5), worn=smoothstep(.42,.74,mid.x*.55+roll.x*.5);
        vec2 slope=roll.yz*vec2(.23,.16)*.62+mid.yz*vec2(.9,.48)*mix(.24,.1,piste);
        // Wind ripples lie across the slope where nobody has groomed.
        float off=1.-piste; if(off>.01){ vec3 rip=bumps(vec2(g.x*1.1+g.y*.8+mid.x*2.2,g.y*3.2+mid.x*1.6),480.); slope+=off*vec2(rip.y*.5,rip.z*2.4)*.085*smoothstep(.9,.12,px*3.2); }
        // Corduroy: fine ridges that wander a little, fade where they are skied out, and step at the seams between passes.
        float groove=0.; if(piste>.01){ float k=g.x*62.+(roll.x-.5)*9.+(mid.x-.5)*1.6, side=length(vec2(dFdx(vSnow.x),dFdy(vSnow.x))), keep=piste*(1.-worn*.8)*smoothstep(1.5,.45,side*62.);
          float crisp=sin(k); crisp=crisp*(1.5-.5*crisp*crisp); slope.x+=cos(k)*(.34-.1*crisp)*keep*(.7+.6*mid.x); groove=(.5-.5*crisp)*keep;
          // Seen from far off the ridges merge; broad machine passes still show as slightly lighter and darker lanes.
          groove+=(.5+.5*sin(g.x*3.7+roll.x))*.22*piste; float lip=(fract(g.x/3.4+.62)-.5)*3.4; slope.x+=1.5*lip*exp(-lip*lip*160.)*piste*near; }
        float cut=0.; if(vFar<70.){ vec2 t=line(g,vec3(-2.6,1.5,.4),.13)*1.+line(g,vec3(-2.2,1.5,.4),.09)*.8+line(g,vec3(1.9,1.9,2.2),.2)+line(g,vec3(.3,2.9,4.1),.16)*.9; t*=smoothstep(.36,.6,mid.x+roll.x*.4)*smoothstep(70.,30.,vFar)*piste; slope.x+=t.x*.22; cut=t.y; }
        float grain=0.; if(near>.01 && uFine>.5){ vec3 a0=bumps(g*vec2(4.6,4.),600.); slope+=a0.yz*.075*near; vec3 a=bumps(g*vec2(13.,12.)+a0.x,1800.), b=bumps(g*vec2(52.,50.),7500.); float fa=near*smoothstep(.7,.15,px*17.), fb=near*smoothstep(.7,.15,px*47.); slope+=(a.yz*.1*fa+b.yz*.13*fb)*(1.-piste*.3); grain=(a.x-.5)*fa+(b.x-.5)*fb; }
        vec3 n=normalize(vUp), eye=normalize(vEye); n=normalize(n+vec3(-slope.x,0.,slope.y));
        float sun=dot(n,uSunV), lit=smoothstep(-.18,.9,sun);
        // Hollows collect sky light; crests and loose powder glow a little as light soaks through.
        float open=(roll.x-.5)*.34+(mid.x-.5)*.26-groove*.2-cut*.3+grain*.3-worn*piste*.05;
        // What the sun misses is lit by the sky, so every hollow turns toward the section's blue rather than gray.
        vec3 snow=mix(uShade,uLit,clamp(lit+open-.05,0.,1.));
        vec3 bend=normalize(uSunV+eye); float gloss=pow(max(dot(n,bend),0.),mix(14.,30.,piste))*(.6+.5*worn*piste);
        snow+=(1.-snow*.75)*uGlint*gloss*.34;
        // Crystals flash only when one happens to face both the sun and the eye, so they wink as the rider moves.
        if(uFine>.5 && vFar<26.){ vec2 q=g*vec2(30.,28.), cell=floor(q); float h=hash(cell), turn=fract(h*41.+dot(eye.xz,vec2(9.,13.))+uTime*.05);
          float wink=step(.9,h)*smoothstep(.13,0.,abs(turn-.5))*smoothstep(.3,.04,length(fract(q)-.3-.4*vec2(fract(h*91.),fract(h*57.)))); snow+=uGlint*wink*smoothstep(26.,6.,vFar)*(.35+.65*lit)*.75*(1.-piste*.4); }
        // Spindrift snakes down the hill.
        if(uWind>.01){ float s=noise(vec2(g.x*.55+sin(g.y*.0837758*2.)*1.3+uTime*.35,g.y*.16+uTime*.9),999.)*.6+noise(vec2(g.x*1.7-uTime*.5,g.y*.4+uTime*2.1),999.)*.4; snow=mix(snow,uLit,smoothstep(.56,.86,s)*uWind*smoothstep(5.,20.,vFar)*.7); }
        gl_FragColor.rgb=snow;
        #include <fog_fragment>`);
    };
    m.customProgramCacheKey=()=>flat ? 'piste' : 'bank';
    return m;
  }

  function snowfield(world) {
    const surface=new THREE.Mesh(new THREE.PlaneGeometry(90,200,1,40),snowMaterial(true));
    surface.rotation.x=-Math.PI/2; surface.position.z=-86; world.add(surface);
    return surface.material;
  }

  // The shape of the hill beside the piste, repeating every 150 m: a plowed bank with uneven edges, then rolling ground that
  // climbs away. Everything standing off the trail asks this for its footing.
  const HILL = (() => {
    const r=random(4127), grid=Array.from({length:64*64},()=>r()), span=150;
    const soft=(a,b,x)=>{ x=Math.max(0,Math.min(1,(x-a)/(b-a))); return x*x*(3-2*x); };
    const wave=(x,z,size,per)=>{ x=x/size+20; z=((z/span*per)%per+per)%per; const i=Math.floor(x), j=Math.floor(z); let u=x-i, v=z-j; u=u*u*(3-2*u); v=v*v*(3-2*v); const at=(a,b)=>grid[((b%per)*64+(a&63))&4095]; return (at(i,j)*(1-u)+at(i+1,j)*u)*(1-v)+(at(i,j+1)*(1-u)+at(i+1,j+1)*u)*v; };
    const edge=(side,z)=>{ const t=TAU*z/span; return 6.3+.2*Math.sin(8*t+side)+.13*Math.cos(13*t)+(wave(side*9,z,3,60)-.5)*.12; };
    const height=(x,z)=>{ const side=x<0 ? -1 : 1, a=Math.abs(x), u=a-edge(side,z), t=TAU*z/span; if(u<=0) return -.04;
      const wall=(.62+.24*Math.sin(7*t+side*2)+.16*Math.cos(11*t))*(.75+.5*wave(x,z,5,34)), out=Math.max(0,a-12);
      return -.04+wall*soft(0,1.5,u)*(1-.3*soft(1.7,4,u))+(wave(x,z,1.5,90)-.5)*.3*soft(.2,1.4,u)+(wave(x,z,4.5,30)-.35)*1.1*soft(1.2,6,u)+(wave(x,z,13,12)-.3)*2.6*soft(6,20,u)+out*out/(out+5)*.27; };
    const normal=(x,z,out=new THREE.Vector3())=>out.set(height(x-.2,z)-height(x+.2,z),.4,height(x,z-.2)-height(x,z+.2)).normalize();
    return {height,normal,edge};
  })();
  function banks(world, span) {
    const positions=[], normals=[], indices=[], n=120, across=[0,.22,.5,.85,1.3,1.9,2.8,4,5.6,7.8,10.6,14.5,20,28,40], N=new THREE.Vector3(), stride=across.length;
    for(const side of [-1,1]){
      const start=positions.length/3;
      for(let i=0;i<=n;i++) for(let j=0;j<stride;j++) {
        const z=span*i/n, x=side*(HILL.edge(side,z)+across[j]+.001); HILL.normal(x,z,N);
        positions.push(x,j ? HILL.height(x,z) : -.05,z); normals.push(N.x,N.y,N.z);
        if(i && j){ const v=start+i*stride+j; indices.push(v-stride-1,v-stride,v,v-stride-1,v,v-1); }
      }
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3)); g.setIndex(indices);
    const m=snowMaterial(false), sections=[new THREE.Mesh(g,m), new THREE.Mesh(g,m)];
    world.add(...sections);
    return {move(offset){
      sections[0].position.z=14+offset-span;
      sections[1].position.z=14+offset-span*2;
    }};
  }

  // A small seated or standing person in a bright jacket.
  function person(k,x,y,z,jacket,hat,sit) {
    k.ball(x,y+.34,z,.17,.25,.15,jacket,{ws:8,hs:5}); k.ball(x,y+.7,z,.12,.13,.12,'#eec2a0',{ws:8,hs:5});
    k.ball(x,y+.77,z-.01,.13,.09,.13,hat,{ws:8,hs:4});
    for(const s of [-1,1]) {
      k.tube([x+s*.16,y+.46,z],[x+s*.2,y+.2,z+.14],.06,.05,jacket,{seg:5});
      if(sit) { k.tube([x+s*.08,y+.14,z+.05],[x+s*.09,y+.1,z+.36],.075,.065,'#2f3350',{seg:5}); k.tube([x+s*.09,y+.1,z+.36],[x+s*.09,y-.3,z+.38],.065,.06,'#2f3350',{seg:5}); k.box(.1,.03,.9,x+s*.09,y-.34,z+.45,s>0 ? hat : jacket); }
      else k.tube([x+s*.07,y+.14,z],[x+s*.08,y-.3,z],.075,.06,'#2f3350',{seg:5});
    }
  }
  // A weathered boulder: a sphere broken by bedding planes, with snow wherever it is flat enough to hold.
  function boulder(k,seed,x,y,z,rx,ry,rz,tint='#77767a',{ws=12,hs=8,snow=.62}={}) {
    const r=random(seed*131+7), cuts=Array.from({length:9},()=>({n:new THREE.Vector3(r()-.5,(r()-.35)*.9,r()-.5).normalize(),d:.62+r()*.26})), v=new THREE.Vector3(), pts=[], c=color(tint), dark=c.clone().multiplyScalar(.62), white=color('#f4f6ff');
    for(let i=0;i<=hs;i++) { const row=[]; for(let j=0;j<ws;j++) { const f=Math.PI*i/hs, t=TAU*(j+(i%2)*.5)/ws; v.set(Math.sin(f)*Math.cos(t),Math.cos(f),Math.sin(f)*Math.sin(t));
      let m=1; for(const q of cuts) { const d=v.dot(q.n); if(d>q.d) m=Math.min(m,q.d/d); } m*=i && i<hs ? .97+r()*.06 : 1; row.push([x+v.x*rx*m,y+v.y*ry*m,z+v.z*rz*m]); } pts.push(row); }
    const paint=n=>n.y>snow ? white : dark.clone().lerp(c,.45+r()*.55);
    for(let i=0;i<hs;i++) for(let j=0;j<ws;j++) { const b=(j+1)%ws, p=pts[i][j], q=pts[i][b], d=pts[i+1][j], e=pts[i+1][b];
      if(i%2) { k.tri(p,q,e,paint); if(i<hs-1) k.tri(p,e,d,paint); } else { if(i) k.tri(p,q,d,paint); if(i<hs-1) k.tri(q,e,d,paint); } }
  }
  // Broken blue ice under a thick lip of snow: a rough ring of points stacked in ledges, with icicles around the rim.
  // The widest ledge matches w and d, so the canyon obstacle looks as wide as it is.
  function cliff(seed,w,h,d) {
    const r=random(seed), k=kit(), rows=7, step=Math.max(.42,Math.min(1.15,(w+d)/9)), ring=[];
    const nx=Math.max(3,Math.round(w/step)), nz=Math.max(2,Math.round(d/step));
    for(let i=0;i<nx;i++) ring.push([-1+2*i/nx,1]); for(let i=0;i<nz;i++) ring.push([1,1-2*i/nz]);
    for(let i=0;i<nx;i++) ring.push([1-2*i/nx,-1]); for(let i=0;i<nz;i++) ring.push([-1,-1+2*i/nz]);
    const n=ring.length, column=ring.map(()=>r()), grid=[];
    for(let i=0;i<=rows;i++) grid.push(ring.map(([x,z],j)=>{
      const corner=Math.abs(x)===1 && Math.abs(z)===1 ? .13 : 0, ledge=i%2 ? .1 : 0, f=1-corner-ledge*(.4+r()*.9)-column[j]*.13-r()*.05;
      return [x*w/2*f+(r()-.5)*step*.22,h*i/rows+(i && i<rows ? (r()-.5)*h/rows*.75 : i ? column[j]*h*.09 : 0),z*d/2*f+(r()-.5)*step*.22]; }));
    const tint=t=>color('#4d7fae').lerp(color('#dcebf3'),Math.max(0,Math.min(1,t)));
    for(let i=0;i<rows;i++) for(let j=0;j<n;j++) {
      const b=(j+1)%n, p=grid[i][j], q=grid[i][b], u=grid[i+1][b], v=grid[i+1][j], hue=N=>tint(i/rows*.5+r()*.13+.12+Math.max(0,N.y)*.5);
      if((i+j)%2) { k.tri(p,q,u,hue); k.tri(p,u,v,hue); } else { k.tri(p,q,v,hue); k.tri(q,u,v,hue); }
    }
    const top=grid[rows], out=q=>[q[0]*1.03,q[1]-.04,q[2]*1.03], up=q=>[q[0]*.97,q[1]+.3,q[2]*.97], peak=[0,h*1.07+.42,0];
    for(let j=0;j<n;j++) {
      const a=top[j], b=top[(j+1)%n];
      k.raw(out(a),out(b),up(b),color('#b9d0f8'),color('#b9d0f8'),color('#f3f8ff')); k.raw(out(a),up(b),up(a),color('#b9d0f8'),color('#f3f8ff'),color('#f3f8ff'));
      k.raw(up(a),up(b),peak,color('#f3f8ff'),color('#f3f8ff'),color('#ffffff'));
      for(let q=0;q<2;q++) { const f=r(), x=out(a).map((c,i)=>c+(out(b)[i]-c)*f), l=.18+r()*.6; k.tube([x[0],x[1]+.04,x[2]],[x[0],x[1]-l,x[2]],.05,0,'#dcf6ff',{seg:4}); }
    }
    return k.build();
  }
  // A log chalet under a thick roof of snow. Windows are separate so they stay lit at night.
  function chalet(w,h,d) {
    const k=kit(), glass=kit(), roof=h*.95, over=.55;
    for(let i=0;i<Math.round(h/.3);i++) k.tube([-w/2-.12,.15+i*.3,d/2],[w/2+.12,.15+i*.3,d/2],.17,.17,i%2 ? '#8f5a38' : '#a0683f',{seg:6,cap:'#d9a877'});
    k.box(w,h,d*.96,0,h/2,-.05,'#7c4c33');
    k.tri([-w/2,h,d/2],[w/2,h,d/2],[0,h+roof,d/2],'#94603e');
    for(const s of [-1,1]) {
      const eave=[s*(w/2+over),h-over*roof/(w/2),0], ridge=[0,h+roof,0], f=d/2+over, lift=.34;
      const e=[eave[0],eave[1],f], g=[eave[0],eave[1],-f], a=[0,ridge[1],f], b=[0,ridge[1],-f], up=q=>[q[0],q[1]+lift,q[2]];
      const q=(...v)=>s>0 ? k.quad(...v) : k.quad(...v.slice(0,4).reverse(),v[4]);
      q(up(e),up(g),up(b),up(a),'#ffffff'); q(e,up(e),up(a),a,'#dfe6fb'); q(g,up(g),up(e),e,'#eef2ff');
      for(let i=0;i<6;i++) k.tube([eave[0],eave[1]+.05,-f+f*2*(i+.5)/6],[eave[0],eave[1]-.3-(i%3)*.12,-f+f*2*(i+.5)/6],.05,0,'#d8f3ff',{seg:4});
    }
    k.box(.5,1.5,.5,w*.27,h+roof*.75,-d*.15,'#7a6f88'); k.box(.62,.18,.62,w*.27,h+roof*.75+.8,-d*.15,'#ffffff');
    k.box(.8,1.35,.1,0,.7,d/2+.18,'#5a3426');
    const pane=(x,y,a,b)=>{ k.box(a+.16,b+.16,.08,x,y,d/2+.15,'#f2e6d2'); glass.raw(...[[-1,-1],[1,-1],[1,1]].map(([i,j])=>[x+i*a/2,y+j*b/2,d/2+.21]),color('#ffe08a')); glass.raw(...[[-1,-1],[1,1],[-1,1]].map(([i,j])=>[x+i*a/2,y+j*b/2,d/2+.21]),color('#ffd06a')); };
    pane(-w*.32,h*.5,.75,.75); pane(w*.32,h*.5,.75,.75); pane(0,h+roof*.36,.8,.7);
    return [k.build(),glass.build()];
  }

  // Section props, built once. Each instance has a fixed slot on the 150 m loop and only shows
  // where the course position under it belongs to a section that uses it.
  function props(world, span, r, soft, needles) {
    const flat=scenic(), lamp=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    const sets=[], set=(key,geo,material,entries)=>{
      const mesh=new THREE.InstancedMesh(geo,material,entries.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled=false; world.add(mesh);
      for(const e of entries) if(e.sink!=null) e.y=HILL.height(e.x,e.z)-e.sink*(e.scale||1);
      const o={key,mesh,entries}; sets.push(o); return o;
    };
    // Frozen Canyon: ice cliffs standing on the banks, in two shapes.
    for(let v=0;v<2;v++) {
      const entries=[];
      for(let i=0;i<14;i++) entries.push({x:(i%2 ? -1 : 1)*(9.4+r()*1.3), z:(Math.floor(i/2)+v*.5)*span/7, scale:.85+r()*.55, turn:(r()-.5)*.22+(r()<.5 ? Math.PI : 0)});
      set('walls',cliff(841+v*38,3.6,5.4,12.6),flat,entries);
    }
    // Ski Resort: chalets with lit windows, slalom flags and strings of lights.
    const homes=[], [wood,glass]=chalet(4.4,2.3,3.6);
    for(let i=0;i<6;i++) { const side=i%2 ? -1 : 1; homes.push({x:side*(11.6+r()*2.4), sink:.32, z:i*span/6+r()*6, scale:1+r()*.35, turn:-side*(.35+r()*.35)}); }
    set('resort',wood,flat,homes); set('resort',glass,lamp,homes);
    const gate=kit(); gate.tube([0,0,0],[0,1.7,0],.035,.03,'#3a4250',{seg:6}); gate.quad([.02,1.15,0],[.02,1.15,.75],[.02,1.65,.75],[.02,1.65,0],'#ffffff');
    const flags=[]; for(let i=0;i<14;i++) flags.push({x:(i%2 ? -1 : 1)*6.7, y:.3, z:i*span/14, scale:1, turn:0});
    // Tinted per flag, so these need their own material: sharing one with untinted instances breaks drawing for good.
    const flag=set('resort',gate.build(),scenic(),flags); flags.forEach((_,i)=>flag.mesh.setColorAt(i,color(i%4<2 ? '#ff5a2a' : '#3d7bea')));
    const bulbs=kit(), wire=kit(); wire.tube([0,0,0],[0,3.3,0],.05,.04,'#5b4038',{seg:5});
    for(let i=0;i<12;i++) { const at=t=>[0,3.3-Math.sin(Math.PI*t)*.75,t*12.5], a=at(i/12), b=at((i+1)/12); wire.tube(a,b,.014,.014,'#2b2f3a',{seg:3}); if(i) bulbs.ball(0,a[1]-.09,a[2],.085,.1,.085,['#ffd86b','#ff7a5c','#7fe3ff','#ffd86b'][i%4],{ws:6,hs:4}); }
    const strings=[]; for(let i=0;i<24;i++) strings.push({x:(i%2 ? -1 : 1)*6.35, z:Math.floor(i/2)*12.5, scale:1, turn:0});
    set('resort',wire.build(),flat,strings); set('resort',bulbs.build(),lamp,strings);
    // Rock and scrub break through the banks everywhere, in loose clusters rather than an even row.
    const clump=(n,near,far)=>{ const list=[]; for(let i=0;i<n;i++) { const home=Math.floor(i/3), h=t=>{ const q=Math.sin((home+1)*t)*4375.5; return q-Math.floor(q); }, side=home%2 ? -1 : 1; list.push({x:side*(near+h(12.9)*(far-near)+(r()-.5)*2.2+.8), z:((home+h(7.7)*.8)*span/(n/3)+(r()-.5)*4.5+span)%span, scale:.5+r()**2*1.25, turn:r()*TAU, sink:.1}); } return list; };
    const stone=kit(); boulder(stone,5,0,.22,0,.95,.72,.8); boulder(stone,9,.95,.05,.35,.5,.42,.46,'#69686d',{ws:9,hs:6}); boulder(stone,14,-.7,0,.5,.34,.3,.36,'#7e7c7e',{ws:8,hs:5});
    set('',stone.build(),flat,clump(21,7.3,15));
    const scrub=flora(), shrub=color('#5c6f45'), dry=color('#8a6f4e');
    for(let i=0;i<9;i++) { const a=i*2.4+r(), l=.42+r()*.35; scrub.bough([0,.03,0],a,l,.17,[.45+r()*.3,.62+r()*.4],(i%3 ? shrub : dry).clone().multiplyScalar(1+r()*.3),i%4===0,.45); }
    for(let i=0;i<9;i++) { const a=r()*TAU, l=.4+r()*.5; scrub.kit.tube([Math.cos(a)*.1,0,Math.sin(a)*.1],[Math.cos(a)*(.15+l*.5),l,Math.sin(a)*(.15+l*.5)],.013,.003,'#6d5444',{seg:3}); }
    set('',scrub.build(),needles,clump(36,7,14));
    // Windfall: a trunk down across the bank with its broken stump, half under the snow.
    const fallen=flora(), bark='#5d463b'; fallen.kit.tube([-2.1,.3,0],[.4,.26,.12],.24,.19,bark,{seg:8,cap:'#b98d62',snow:.4}); fallen.kit.tube([.4,.26,.12],[3,.16,.1],.19,.05,bark,{seg:7,snow:.4});
    fallen.kit.tube([-2.9,-.2,.1],[-2.85,.62,.06],.29,.24,bark,{seg:8}); for(const [a,h] of [[.4,1.02],[2,.86],[3.4,1.1],[5,.8]]) fallen.kit.tube([-2.85+Math.cos(a)*.13,.5,.06+Math.sin(a)*.13],[-2.85+Math.cos(a)*.17,h,.06+Math.sin(a)*.17],.1,0,'#b98d62',{seg:4});
    fallen.kit.ball(-2.87,-.05,.08,.75,.25,.65,'#f4f6ff',{ws:9,hs:5,rough:.2});
    for(let i=0;i<18;i++) { const x=.2+i*.155, s=i%2 ? 1 : -1; fallen.bough([x,.24,.1],s*(1.05-i*.02)+(r()-.5)*.4,1.05-.045*i+r()*.2,.32,[.16*(i%3),-.08],color('#4d6b46').multiplyScalar(1+r()*.3),i%3===0,.45); }
    const windfall=[]; for(let i=0;i<6;i++) { const side=i%2 ? -1 : 1; windfall.push({x:side*(9.6+r()*3), z:(i+r()*.7)*span/6, scale:.85+r()*.4, turn:(side>0 ? .5 : 2.4)+r()*.9, sink:.08}); }
    set('fallen',fallen.build(),needles,windfall);
    // Slabs and blocks left by an old slide.
    const slab=kit(); for(let i=0;i<7;i++) { const a=i*2.3, d=i ? .5+r()*1.1 : 0; boulder(slab,40+i,Math.cos(a)*d,.05+r()*.2,Math.sin(a)*d,.32+r()*.42,.28+r()*.34,.32+r()*.36,'#c3cfec',{ws:7,hs:5,snow:.35}); }
    set('debris',slab.build(),flat,clump(30,6.9,13).map(e=>({...e,scale:e.scale*1.1})));
    // Weathered rail fence along the bank, in runs with gaps.
    const rail=kit(), wood2='#77604f'; for(const z of [0,2.5]) rail.tube([0,-.4,z],[(z-1)*.03,1.02,z],.075,.062,wood2,{seg:6,cap:'#f4f6ff'});
    rail.tube([.07,.45,-.12],[.06,.4,2.62],.045,.04,'#87705c',{seg:5,snow:.45}); rail.tube([.07,.83,-.1],[.08,.87,2.6],.045,.04,'#806854',{seg:5,snow:.45});
    const rails=[]; for(let i=0;i<36;i++) { const run=Math.floor(i/6), side=run%2 ? -1 : 1, z=(run*span/6+4+(i%6)*2.5)%span; rails.push({x:side*8.35, z, scale:1, turn:0, sink:.05}); }
    set('fence',rail.build(),flat,rails);
    // Trail signs: a routed board and a piste disc on two posts.
    const board=kit(); for(const s of [-1,1]) board.tube([s*.55,-.5,0],[s*.55,1.75,0],.06,.055,'#6a5142',{seg:6}); board.box(1.5,.52,.07,0,1.4,.05,'#7d5a40'); board.box(1.38,.4,.02,0,1.4,.092,'#2f5a52'); board.box(1.62,.09,.2,0,1.71,.04,'#f4f6ff');
    board.box(.62,.05,.02,.2,1.47,.106,'#efe9dc'); board.box(.42,.05,.02,.1,1.35,.106,'#efe9dc'); board.tube([-.45,1.4,.1],[-.45,1.4,.115],.13,.13,'#3f7bd8',{seg:12,cap:'#3f7bd8'});
    const boards=[]; for(let i=0;i<4;i++) { const side=i%2 ? -1 : 1; boards.push({x:side*7.5, z:i*span/4+11+r()*8, scale:1.05, turn:-side*.3, sink:.02}); }
    set('signs',board.build(),flat,boards);
    // People stopped on the bank to take in the view.
    const crowd=kit(); person(crowd,0,.34,0,'#c9503a','#2b2f3a',false); person(crowd,.85,.3,.3,'#3a78b8','#e8d9b8',false); person(crowd,-.8,.32,.5,'#d8a63a','#7a3f8a',false);
    for(const [x,z] of [[0,0],[.85,.3],[-.8,.5]]) { crowd.box(.09,.03,1.5,x-.09,.02,z,'#30343f'); crowd.box(.09,.03,1.5,x+.09,.02,z,'#30343f'); for(const s of [-1,1]) crowd.tube([x+s*.27,.6,z+.16],[x+s*.34,.02,z+.3],.012,.01,'#3a4250',{seg:3}); }
    const groups=[]; for(let i=0;i<5;i++) { const side=i%2 ? -1 : 1; groups.push({x:side*(9+r()*4), z:(i+r()*.6)*span/5, scale:1.05, turn:-side*(.6+r()*1.4), sink:0}); }
    set('people',crowd.build(),flat,groups);
    // Snow machines throw powder over the banks.
    const gun=kit(); gun.tube([0,0,0],[0,1.35,0],.09,.07,'#3a4250',{seg:6}); for(const s of [-1,0,1]) gun.tube([0,.25,0],[s*.6,0,s ? -.3 : .6],.05,.04,'#3a4250',{seg:5});
    gun.tube([-.35,1.55,0],[.5,1.95,0],.3,.4,'#ffb02e',{seg:12}); gun.tube([.42,1.91,0],[.56,1.98,0],.42,.42,'#ffffff',{seg:12}); gun.tube([-.4,1.52,0],[-.35,1.55,0],.2,.3,'#d9761c',{seg:12,cap:'#5a3426'});
    const guns=[]; for(let i=0;i<4;i++) { const side=i%2 ? -1 : 1; guns.push({x:side*8.1, sink:.12, z:i*span/4+20+r()*8, scale:1.15, turn:side>0 ? Math.PI : 0, side}); }
    set('guns',gun.build(),flat,guns);
    const mist=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:soft,transparent:true,opacity:.42,depthWrite:false}),guns.length*7+homes.length*5);
    mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mist.frustumCulled=false; world.add(mist);

    // One chairlift crosses the trail per loop in the resort. Its towers stand well outside the trail and the chairs hang
    // above the highest jump, so nothing here can touch the rider. Another line runs up the right bank.
    const lift=new THREE.Group(), steel=flat, metal='#69707f';
    // Tubular towers on concrete footings, a braced crossarm, and rubber-lined wheels that carry the rope.
    const mast=(k,x,h,arm,along)=>{
      k.tube([x,-.6,0],[x,.35,0],.46,.42,'#9a98a2',{seg:8,cap:'#f4f6ff'}); k.tube([x,.3,0],[x,h*.5,0],.23,.19,metal,{seg:9}); k.tube([x,h*.5,0],[x,h,0],.19,.14,metal,{seg:9}); k.tube([x,h*.5-.06,0],[x,h*.5+.06,0],.26,.26,'#565c6a',{seg:9});
      for(const s of [-1,1]) k.tube([x+s*.12,.6,.24],[x+s*.12,h-.2,.2],.017,.017,'#8a909e',{seg:3}); for(let i=0;i<h/.42-2;i++) k.box(.24,.025,.025,x,.75+i*.42,.23,'#8a909e');
      const tip=s=>along ? [x,h+.05,s*arm] : [x+s*arm,h+.05,0];
      k.tube(tip(-1),tip(1),.1,.1,metal,{seg:6,cap:metal,snow:.4}); for(const s of [-1,1]) { k.tube([x,h-.75,0],tip(s*.72),.05,.05,'#565c6a',{seg:5}); const t=tip(s); k.box(along ? 1.5 : .09,.1,along ? .09 : 1.5,t[0],t[1]+.16,t[2],'#c98a2e');
        for(let i=-2;i<3;i++) { const o=i*.3, c=[t[0]+(along ? o : 0),t[1]+.12,t[2]+(along ? 0 : o)], a=along ? [0,0,.07] : [.07,0,0]; k.tube(c.map((v,q)=>v-a[q]),c.map((v,q)=>v+a[q]),.12,.12,'#2f333d',{seg:8,cap:'#8a909e'}); } }
    };
    const span2=kit(); for(const s of [-1,1]) mast(span2,s*10.5,8.35,1,true);
    for(const z of [-1,1]) for(let i=0;i<8;i++) { const at=t=>[-10.5+21*t,8.66-.28*Math.sin(Math.PI*t),z]; span2.tube(at(i/8),at((i+1)/8),.028,.028,'#2f333d',{seg:4}); }
    lift.add(new THREE.Mesh(span2.build(),flat));
    const seats=[['#ff5a3c','#ffd23f','#3aa6ff','#ffffff'],['#8a4fff','#33d1a0','#ff4f8b','#2b2f3a'],['#ffb02e','#e8402a','#25c2d1','#ffd23f']].map(([a,b,c,d])=>{
      const k=kit(); k.box(.12,.2,.34,0,.02,0,'#565c6a'); k.tube([0,0,0],[0,-1.05,-.12],.035,.035,metal,{seg:5}); for(const s of [-1,1]) { k.tube([s*.66,-1.5,-.22],[s*.7,-1.62,.42],.022,.022,metal,{seg:4}); k.tube([s*.5,-1.62,.42],[s*.42,-2.42,.5],.02,.02,metal,{seg:4}); } k.tube([-.7,-1.62,.42],[.7,-1.62,.42],.026,.026,metal,{seg:4}); k.tube([-.56,-2.42,.5],[.56,-2.42,.5],.024,.024,metal,{seg:4}); for(const s of [-1,1]) k.tube([0,-1.05,-.12],[s*.66,-1.5,-.22],.035,.035,metal,{seg:5});
      k.box(1.4,.1,.5,0,-2.05,.02,'#3b4150'); k.box(1.4,.5,.08,0,-1.77,-.24,'#4a5160'); k.box(1.42,.07,.1,0,-1.52,-.24,'#c9502e'); person(k,-.33,-2.08,0,a,b,true); person(k,.33,-2.08,0,c,d,true); return k.build(); });
    const chairs=[]; for(let i=0;i<4;i++) { const c=new THREE.Mesh(seats[i%3],flat); c.position.set(0,8.45,i%2 ? 1 : -1); lift.add(c); chairs.push(c); }
    lift.visible=false; world.add(lift);
    const pylon=kit(); mast(pylon,0,7.15,.95,false);
    for(const s of [-1,1]) for(let i=0;i<6;i++) { const at=t=>[s*.95,7.44-.3*Math.sin(Math.PI*t),-t*span/4]; pylon.tube(at(i/6),at((i+1)/6),.024,.024,'#2f333d',{seg:4}); }
    const towers=[]; for(let i=0;i<4;i++) towers.push({x:9.3, y:HILL.height(9.3,i*span/4+9)*.4, z:i*span/4+9, scale:1, turn:0});
    set('lift',pylon.build(),flat,towers);
    const riders=[0,1,2].map(v=>{ const list=[]; for(let i=0;i<4;i++) list.push({x:9.3-.95, z:(i*3+v)*span/12}); const m=new THREE.InstancedMesh(seats[v],flat,4); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled=false; world.add(m); return {mesh:m,list}; });
    const ha=new THREE.InstancedMesh(new THREE.PlaneGeometry(1.7,.85),new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,fog:false,map:texture(256,128,(c,w,h)=>{
      c.fillStyle='#ffffff'; c.beginPath(); c.ellipse(w/2,h*.44,w*.47,h*.38,0,0,TAU); c.fill(); c.beginPath(); c.moveTo(w*.4,h*.75); c.lineTo(w*.48,h*.99); c.lineTo(w*.58,h*.75); c.fill();
      c.fillStyle='#e8402a'; c.font='900 58px "Arial Rounded MT Bold",Arial,sans-serif'; c.textAlign='center'; c.textBaseline='middle'; c.fillText('HA HA!',w/2,h*.46); })}),12);
    ha.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ha.frustumCulled=false; ha.visible=false; world.add(ha);
    // Birds cross high over the valley.
    const wing=kit(); for(const s of [-1,1]) { wing.raw([0,0,-.18],[s*.75,.28,.02],[0,0,.2],color('#3b3f63')); wing.raw([s*.75,.28,.02],[s*1.45,.08,.22],[s*.35,.12,.14],color('#4a4f78')); }
    const birds=new THREE.InstancedMesh(wing.build(),new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,fog:false}),9);
    birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage); birds.frustumCulled=false; world.add(birds);
    return {lift, chairs, sets, guns, homes, mist, riders, ha, birds, material:flat, steel};
  }

  // Sky effects live on the backdrop, so they follow its framing.
  function effects(backdrop, world) {
    const r=random(901);
    const curtains=texture(512,128,(c,w,h)=>{
      // Three folded ribbons, drawn a column at a time. Whole numbers of waves make the texture wrap cleanly,
      // and each column fades to nothing at both ends so no edge shows against the sky.
      for(const [hue,base,waves,gain] of [['96,255,190',.62,2,.5],['110,205,255',.5,3,.3],['190,130,255',.4,1,.32]]){
        const shift=r()*TAU;
        for(let x=0;x<w;x++){
          const a=x/w*TAU, foot=h*(base+.13*Math.sin(a*waves+shift)+.05*Math.sin(a*5+shift*2)), tall=h*(.34+.07*Math.sin(a*4+shift));
          const ray=.62+.2*Math.sin(a*23+shift)+.18*Math.sin(a*41+shift*3), alpha=gain*ray*(.55+.45*Math.sin(a*waves+shift*1.7));
          const top=Math.max(0,foot-tall), g=c.createLinearGradient(0,top,0,foot+h*.1);
          g.addColorStop(0,`rgba(${hue},0)`); g.addColorStop(.72,`rgba(${hue},${alpha})`); g.addColorStop(1,`rgba(${hue},0)`);
          c.fillStyle=g; c.fillRect(x,top,1,foot+h*.1-top);
        }
      }
    });
    curtains.wrapS=THREE.RepeatWrapping;
    const aurora=new THREE.Mesh(new THREE.PlaneGeometry(484,96),new THREE.MeshBasicMaterial({map:curtains,transparent:true,opacity:0,
      blending:THREE.AdditiveBlending,fog:false,depthWrite:false,depthTest:false}));
    aurora.position.set(0,58,.5); aurora.renderOrder=-9; aurora.visible=false; backdrop.add(aurora);
    const cloud=texture(256,128,(c,w,h)=>{
      for(let i=0;i<60;i++){
        const x=w*(.2+r()*.6), y=h*(.38+r()*.22), rad=10+r()*34, g=c.createRadialGradient(x,y,0,x,y,rad);
        g.addColorStop(0,'rgba(255,255,255,.55)'); g.addColorStop(1,'rgba(255,255,255,0)');
        c.fillStyle=g; c.fillRect(0,0,w,h);
      }
    });
    const powder=new THREE.Mesh(new THREE.PlaneGeometry(190,70),new THREE.MeshBasicMaterial({map:cloud,transparent:true,opacity:0,
      fog:false,depthWrite:false,depthTest:false}));
    powder.position.set(95,-18,.6); powder.renderOrder=-8; powder.visible=false; backdrop.add(powder);
    // Gust spray rises from the banks well beyond the nearest 70 m of trail.
    const spray=[];
    for(const s of [-1,1]){
      const m=new THREE.Mesh(new THREE.PlaneGeometry(16,6),new THREE.MeshBasicMaterial({map:cloud,transparent:true,opacity:0,depthWrite:false}));
      m.position.set(s*12,2.5,-96); m.visible=false; world.add(m); spray.push(m);
    }
    return {aurora, powder, spray};
  }

  function build(scene,world,span) {
    const {backdrop,u:air,village}=panorama(scene); snowfield(world); const bank=banks(world,span);
    const soft=softDot(128,[[0,1],[.45,.65],[1,0]]);
    // Treetops sway and boughs lift. sway.y is the strength, so Reduce Motion can hold them still.
    const sway={value:new THREE.Vector2()};
    // Needles, bark and lying snow share one material. The bough texture says which is which, so the green takes the section's
    // tint while the snow stays the color of the snow around it.
    const needle=(bough,solids)=>{ const needles=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,alphaTest:.4,alphaToCoverage:true});
    needles.extensions={derivatives:true};
    needles.onBeforeCompile=s=>{ lights(s);
      Object.assign(s.uniforms,{uSway:sway,uBough:bough,uGround:LIT.ground,uSolid:{value:solids}});
      s.vertexShader='uniform vec2 uSway; varying vec2 vLeaf; varying vec3 vLight; varying float vFar;\n'+LIGHTS+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        #ifdef USE_INSTANCING
          float phase=instanceMatrix[3].x*1.7;
        #else
          float phase=modelMatrix[3].x*1.7;
        #endif
        float reach=dot(position.xz,position.xz), gust=.6+.4*sin(uSway.x*.43+phase*.3);
        transformed.x+=sin(uSway.x*1.6+phase)*uSway.y*position.y*position.y*.006*gust;
        transformed.y+=sin(uSway.x*3.1+phase+position.x*3.+position.z*4.+position.y*2.)*uSway.y*min(reach,1.6)*.022*gust;`)
        .replace('#include <project_vertex>',`#include <project_vertex>
        vLeaf=uv; vFar=-mvPosition.z; vec3 wn=worldNormal(); float wrap=.5+.5*dot(wn,uSunV);
        // The sun is behind most of what the rider sees, so it also comes through the thin outer needles.
        vLight=mix(uBounceL,uSkyL,.5+.5*wn.y)*.92+uSunL*(wrap*wrap*.95+.16*min(reach,1.));`);
      s.fragmentShader='uniform sampler2D uBough; uniform float uSolid; uniform vec3 uGround; varying vec2 vLeaf; varying vec3 vLight; varying float vFar;\n'+s.fragmentShader
        .replace('#include <color_fragment>',`vec4 leaf=texture2D(uBough,vLeaf); float mip=max(0.,log2(length(fwidth(vLeaf*1024.))));
        float solid=step(vLeaf.y,.1)*uSolid; leaf.rgb/=max(leaf.a,.05); diffuseColor.a=mix(leaf.a*(1.+mip*.3),1.,solid);
        // Anything between the camera and the rider thins out instead of blocking the view.
        if(vFar<3.1){ float order=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))); if(order>smoothstep(1.2,3.1,vFar)) discard; }
        float white=smoothstep(.35,.65,leaf.g)*(1.-solid);
        // Blue marks bark in the baked distant trees.
        diffuseColor.rgb=mix(diffuseColor.rgb*mix(vColor,vec3(.36,.29,.25),leaf.b)*mix(leaf.r*1.45,1.,solid),uGround*vec3(.93,.95,1.)*(.5+.5*leaf.r),white)*vLight;`);
    };
    needles.customProgramCacheKey=()=>'needles'; return needles; };
    const sheet={value:boughs()}, needles=needle(sheet,1), cards={value:null}, faraway=needle(cards,0);
    const grown=TREES.map(make=>make()), shapes=grown.map(g=>g.near);
    // Beyond the near field each conifer is a picture of itself: the full model, photographed once from the trail into one
    // cell of an atlas. Red keeps the shading, green the snow and blue the bark, so the section still lights and tints it.
    const CELL={w:256,h:512,cols:8,rows:2}, cell=grown.map(({near,base})=>{ if(!base) return near; near.computeBoundingBox();
      const b=near.boundingBox, half=Math.max(-b.min.x,b.max.x)*1.03, low=-.12, tall=(b.max.y+.03-low); return {half,low,tall,base}; });
    const pictures=cell.map((c,i)=>{ if(!c.tall) return c; const g=new THREE.PlaneGeometry(c.half*2,c.tall), uv=g.attributes.uv, n=[], tint=[];
      g.translate(0,c.low+c.tall/2,0); for(let k=0;k<4;k++) { uv.setXY(k,(i%8+.01+uv.getX(k)*.98)/8,(Math.floor(i/8)+.003+uv.getY(k)*.994)/2); n.push(.36,.66,.66); tint.push(c.base.r,c.base.g,c.base.b); }
      g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3)); g.setAttribute('color',new THREE.Float32BufferAttribute(tint,3)); return g; });
    function bake(renderer) {
      if(!renderer.setRenderTarget) return;
      const target=new THREE.WebGLRenderTarget(CELL.w*CELL.cols,CELL.h*CELL.rows,{minFilter:THREE.LinearMipmapLinearFilter,generateMipmaps:true}), stage=new THREE.Scene(), lens=new THREE.OrthographicCamera(-1,1,1,-1,-10,10);
      const film=new THREE.ShaderMaterial({side:THREE.DoubleSide,uniforms:{uBough:sheet,uSunV:LIT.dir,uBase:{value:1}},vertexColors:true,
        vertexShader:'uniform vec3 uSunV; varying vec2 vLeaf; varying vec3 vTone; varying float vL; void main(){ vLeaf=uv; vTone=color; float w=.5+.5*dot(normalize(normal),uSunV); vL=(.44+.2*normal.y+w*w*.72); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader:`uniform sampler2D uBough; uniform float uBase; varying vec2 vLeaf; varying vec3 vTone; varying float vL;
          void main(){ vec4 leaf=texture2D(uBough,vLeaf); float solid=step(vLeaf.y,.1); if(mix(leaf.a,1.,solid)<.4) discard; leaf.rgb/=max(leaf.a,.05);
            float white=smoothstep(.35,.65,leaf.g)*(1.-solid), bark=solid*step(vTone.g,vTone.r), tone=dot(vTone,vec3(.333))/uBase;
            gl_FragColor=vec4(clamp(mix(mix(leaf.r*tone,.55*tone,solid),leaf.r,white)*vL,0.,1.),white,bark*.9,1.); }`});
      const mesh=new THREE.Mesh(shapes[0],film), was=renderer.getClearColor(new THREE.Color()), alpha=renderer.getClearAlpha(); stage.add(mesh);
      target.scissorTest=true; renderer.setClearColor(0,0);
      cell.forEach((c,i)=>{ if(!c.tall) return; mesh.geometry=shapes[i]; film.uniforms.uBase.value=(c.base.r+c.base.g+c.base.b)/3; film.uniformsNeedUpdate=true;
        lens.left=-c.half; lens.right=c.half; lens.bottom=c.low; lens.top=c.low+c.tall; lens.updateProjectionMatrix();
        const x=i%8*CELL.w, y=Math.floor(i/8)*CELL.h; target.viewport.set(x,y,CELL.w,CELL.h); target.scissor.set(x,y,CELL.w,CELL.h); renderer.setRenderTarget(target); renderer.clear(); renderer.render(stage,lens); });
      renderer.setRenderTarget(null); renderer.setClearColor(was,alpha); if(cards.value) cards.value.dispose(); cards.value=target.texture; film.dispose();
    }
    const shade=new THREE.MeshBasicMaterial({map:shadeMap(),color:0x3c4c6c,
      transparent:true,opacity:.5,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-6});
    // The sun is up the trail on the right. Extend shadows toward the lower left.
    const shadow=new THREE.PlaneGeometry(2.7,5);
    shadow.rotateX(-Math.PI/2); shadow.translate(0,.03,2.2); shadow.rotateY(-.93);
    // Obstacle trees use the same models. Children are the tree, which leans and shakes, and its shadow.
    function tree(shape) {
      const g=new THREE.Group();
      g.add(new THREE.Mesh(shapes[shape],needles),new THREE.Mesh(shadow,shade));
      return g;
    }
    const pickTree=(mix,k)=>{ const list=FORESTS[mix] || FORESTS.summit; return list[Math.floor(Math.abs(k)*list.length)%list.length]; };
    const r=random(369), count=128, slots=[], copse=[];
    function batch(geo,material,n) {
      const mesh=new THREE.InstancedMesh(geo,material,n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled=false; world.add(mesh); return mesh;
    }
    const shadows=batch(shadow,shade,count), stands=shapes.map(shape=>batch(shape,needles,count)), distant=pictures.map((g,i)=>batch(g,cell[i].tall ? faraway : needles,count));
    // Trees gather in copses with open snow between them; a few stand alone.
    for(let i=0;i<26;i++) copse.push({x:(i%2 ? -1 : 1)*(9+r()**1.3*13), z:(i+r()*.9)*span/26, pick:r()});
    const lay=new THREE.Quaternion(), upward=new THREE.Vector3(0,1,0), slant=new THREE.Vector3();
    for(let i=0;i<count;i++) {
      const c=copse[i%26], alone=i>=104, side=alone ? (i%2 ? -1 : 1) : Math.sign(c.x), a=r()*TAU, d=.6+r()**.7*3.6;
      const x=alone ? 7.8+r()**1.6*20 : Math.max(7.6+r()*.7,Math.abs(c.x)+Math.cos(a)*d), z=((alone ? r()*span : c.z+Math.sin(a)*d*1.15)+span)%span, X=x*side;
      const seat=q=>({x:q, y:HILL.height(q,z)-.06, lay:lay.setFromUnitVectors(upward,HILL.normal(q,z,slant)).clone()});
      slots.push({here:seat(X), aside:X>7 && X<12.2 ? seat(X+5) : null, z, scale:(.62+r()**1.4*.86+(x>13 ? .32 : 0)),
        w:.86+r()*.3, h:.84+r()*.42, lean:(r()-.5)*.13, turn:r()*TAU, pick:alone ? r() : (c.pick+(r()<.7 ? r()*.22 : r()))%1});
    }
    const extra=props(world,span,random(733),soft,needles), fx=effects(backdrop,world);
    const matrix=new THREE.Matrix4(), at3=new THREE.Vector3(), rot=new THREE.Quaternion(), euler=new THREE.Euler(), size=new THREE.Vector3();
    const place=(mesh,i,x,y,z,sx,sy=sx,sz=sx,turn=0,lean=0,pitch=0)=>{
      mesh.setMatrixAt(i,matrix.compose(at3.set(x,y,z),rot.setFromEuler(euler.set(pitch,turn,lean)),size.set(sx,sy,sz)));
    };
    let offset=0, laughT=0, laughAt=0, liftNear=false;
    function scroll(d) {
      offset=(offset+d)%span;
      SNOW.offset.value=offset;
      bank.move(offset);
    }
    // Place the instanced scenery for a rider at course distance dist. scenery(course) returns the section's scenery:
    // tree scale and mix, and which props stand there.
    function view(dist, scenery, time=0, still=true) {
      SNOW.time.value=still ? 0 : time; SNOW.wind.value=still ? 0 : gustiness; air.time.value=still ? 0 : time; sway.value.set(time,still ? 0 : 1);
      for(let i=0;i<stands.length;i++) stands[i].count=distant[i].count=0;
      for(let i=0;i<count;i++) {
        const e=slots[i], depth=(e.z+offset)%span-span+14, course=dist-depth, here=scenery(course), k=e.scale*here.trees;
        // The lift line needs a clear strip on the right bank.
        const at=here.lift && e.aside || e.here, x=at.x;
        // Each slot grows a different tree on every loop. Beyond 46 m the light copies stand in.
        const kind=pickTree(here.mix,(e.pick+(Math.floor(course/span)+1)*.382)%1), distantly=depth<-38, mesh=(distantly ? distant : stands)[kind];
        place(mesh,mesh.count++,x,at.y,depth,k*e.w,k*e.h,k*e.w,distantly && cell[kind].tall ? 0 : e.turn,e.lean);
        shadows.setMatrixAt(i,matrix.compose(at3.set(x,at.y+.08,depth),at.lay,size.set(k*e.w,1,k*e.h)));
      }
      for(let i=0;i<stands.length;i++) for(let q=0;q<2;q++) { const mesh=q ? distant[i] : stands[i]; mesh.visible=mesh.count>0; if(mesh.visible) mesh.instanceMatrix.needsUpdate=true; }
      shadows.instanceMatrix.needsUpdate=true;
      for(const {key,mesh,entries} of extra.sets) {
        let any=false;
        for(let i=0;i<entries.length;i++) {
          const e=entries[i], depth=(e.z+offset)%span-span+14, k=!key || scenery(dist-depth)[key] ? e.scale : 0;
          if(k) any=true;
          place(mesh,i,e.x,e.y||0,depth,k,k,k,e.turn);
        }
        mesh.visible=any; if(any) mesh.instanceMatrix.needsUpdate=true;
      }
      // Powder arcs from each machine toward the trail edge, fading as it spreads.
      extra.guns.forEach((g,i)=>{
        const depth=(g.z+offset)%span-span+14, on=scenery(dist-depth).guns ? 1 : 0;
        for(let j=0;j<7;j++) { const t=((still ? 0 : time*.55)+j/7)%1; place(extra.mist,i*7+j,g.x-g.side*(.7+t*3.4),2.9+t*1.9-t*t*3.1,depth+.1*j,on*(.7+t*3)); }
      });
      // Wood smoke climbs from the chalet chimneys and bends downwind.
      extra.homes.forEach((g,i)=>{
        const depth=(g.z+offset)%span-span+14, on=scenery(dist-depth).resort && depth<4 ? g.scale : 0;
        for(let j=0;j<5;j++) { const t=((still ? .3 : time*.13)+j/5)%1; place(extra.mist,extra.guns.length*7+i*5+j,g.x+1.1*g.scale+t*t*1.8,g.y+(4.6+t*3.6)*g.scale,depth-.4+.05*j,on*(.35+t*1.5)*Math.min(1,(1-t)*3)); }
      });
      extra.mist.instanceMatrix.needsUpdate=true;
      const laughing=laughT>0 ? Math.min(1,laughT*2) : 0, seconds=still ? 0 : time;
      let bubbles=0; liftNear=false;
      extra.riders.forEach(({mesh,list},v)=>{
        list.forEach((e,i)=>{
          const depth=(e.z+offset+span-seconds*1.6%span)%span-span+14, on=scenery(dist-depth).lift ? 1 : 0;
          const bob=laughing*(still ? 0 : Math.abs(Math.sin(time*11+i*2+v))*.16), swing=still ? 0 : Math.sin(time*1.3+i+v*2)*.05;
          place(mesh,i,e.x,7.24+bob,depth,on*1.12,on*1.12,on*1.12,0,swing+laughing*(still ? 0 : Math.sin(time*13+i)*.09));
          if(on && depth<0 && depth>-75) { liftNear=true; if(laughing && bubbles<12) place(extra.ha,bubbles++,e.x-.2,8.1+bob,depth,laughing*(1+Math.min(1.6,-depth*.032))); }
        });
        mesh.instanceMatrix.needsUpdate=true;
      });
      extra.ha.count=bubbles; extra.ha.visible=bubbles>0; extra.ha.instanceMatrix.needsUpdate=true;
      if(laughT>0) laughT=Math.max(0,laughT-Math.min(.1,Math.max(0,time-laughAt))); laughAt=time;
      for(let i=0;i<9;i++) {
        const lead=Math.abs(i-4), x=(seconds*2.4)%110-55+(i-4)*2.3, flap=still ? .5 : Math.sin(time*7+i*1.9);
        place(extra.birds,i,x,31-lead*.6+Math.sin(seconds*.5+i)*.5,-88+lead*1.7,1.05,1.05*(flap*1.5),1.05,-.7);
      }
      extra.birds.instanceMatrix.needsUpdate=true;
      const liftDepth=(span*.5+offset)%span-span+14;
      extra.lift.visible=!!scenery(dist-liftDepth).resort;
      extra.lift.position.z=liftDepth;
      if(extra.lift.visible) extra.chairs.forEach((c,k)=>{ c.position.x=(still ? k*5.2 : (time*2.2+k*5.2)%20.8)-10.4; });
    }
    // People on the lift laugh when the rider crashes. Returns whether anyone is close enough to be heard.
    function laugh() { laughT=1.9; return liftNear; }
    // Set every scenery light from the section palette. ground and pines dim the snow and the trees at night.
    const white=color('#ffffff'), headings={summit:0,forest:.25,canyon:.5,resort:.75,avalanche:.25,night:0}; let gustiness=.4;
    function tint(ground, pines) {
      extra.material.color.copy(ground); extra.mist.material.color.copy(ground); needles.color.copy(pines); faraway.color.copy(pines); LIT.ground.value.copy(ground);
    }
    // Color the sky, peaks and snow light. from, to and blend say which valley each section looks up.
    function paint(P, haze, gust, hot=false, from='summit', to=from, blend=0) {
      for(const k of ['top','mid','low','sunC','rockA','rockB','snowA','snowB','hill']) air[k].value.copy(P[k]);
      for(const k of ['stars','clouds','rays']) air[k].value=P[k];
      if(hot) air.clouds.value=0;   // the costliest part of the sky; dropped when the phone runs hot
      SNOW.fine.value=hot ? 0 : 1; gustiness=.34+.4*P.powder+.6*gust;
      air.view.value.set(headings[from],headings[to],blend);
      air.haze.value.copy(haze); air.gust.value=gust;
      const day=1-P.stars;
      LIT.sun.value.copy(P.sunC).lerp(white,.35).multiplyScalar(P.sunI*(.62+.1*P.stars));
      LIT.sky.value.copy(P.hemi).lerp(P.shade,.42).multiplyScalar(P.hemiI*.86); LIT.bounce.value.copy(P.shade).lerp(P.ground,.2).multiplyScalar(.62);
      SNOW.sun.value.copy(white).lerp(P.sunC,.12*day+.05).multiply(P.ground).multiplyScalar(.985); SNOW.shade.value.copy(P.shade).lerp(white,.06).multiply(P.ground).multiplyScalar(.97); LIT.top.value=Math.max(P.ground.r,.3);
      SNOW.glint.value.copy(P.sunC).lerp(white,.4).multiplyScalar(.5+.5*P.sunI);
      shade.color.copy(P.shade).multiply(P.ground).multiplyScalar(.42); shade.opacity=.4+.32*Math.min(1,P.sunI*.9)-.12*P.stars;
      village.material.color.setRGB(1,1,1).lerp(haze,.35); extra.birds.visible=P.stars<.5;
    }
    // aurora and powder are 0..1 section weights; gust is 0..1 for the current snow gust.
    function sky(aurora, powder, gust, time, still) {
      fx.aurora.visible=aurora>.01; fx.aurora.material.opacity=aurora*.9;
      if(!still) fx.aurora.material.map.offset.x=time*.004;
      fx.powder.visible=powder>.01; fx.powder.material.opacity=powder*(.55+.35*gust);
      fx.powder.position.x=still ? 95 : 95-14*Math.sin(time*.07);
      for(const m of fx.spray){ m.visible=gust>.01; m.material.opacity=gust*.7; }
    }
    // Obstacles share the kit and one material, so each is a single draw call.
    const models={};
    const model=(name,make)=>new THREE.Mesh(models[name] ||= make(kit()),extra.material);
    scroll(0); view(0,()=>({trees:1,mix:'summit'}));
    return {bake,tree,pickTree,model,cliff,person,soft,scroll,view,tint,paint,sky,laugh,backdrop,fx,props:extra};
  }
  return {build,softDot};
})();
