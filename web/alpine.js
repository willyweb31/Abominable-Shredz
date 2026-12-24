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

  // The mountains are painted once as masks, one range per color channel: far peaks, near peaks, wooded hills.
  // The value inside each mask runs rock shade, rock light, snow shade, snow light. The shader colors them, so every
  // section has its own sky and light and they blend smoothly. Coordinates are slopes from the horizon.
  function ranges() {
    const r = random(578), W = 2048, H = 1024, size = W/2.2, v = t => { const k=Math.round((.3+.7*t)*255); return `rgb(${k},${k},${k})`; };
    function mask(channel, paint) {
      const canvas=document.createElement('canvas'); canvas.width=W; canvas.height=H;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#000'; ctx.fillRect(0,0,W,H);
      ctx.save(); ctx.translate(W/2,H*.68); ctx.scale(size,-size); paint(ctx); ctx.restore();
      ctx.globalCompositeOperation='multiply'; ctx.fillStyle=channel; ctx.fillRect(0,0,W,H);
      return canvas;
    }
    function poly(ctx, fill, points) {
      ctx.fillStyle=fill; ctx.beginPath();
      for(const [x,y] of points) ctx.lineTo(x,y);
      ctx.closePath(); ctx.fill();
    }
    // Subdivide the crests, then split each face into sunlit snow and cool gullies.
    function ridge(ctx, peaks, rough) {
      const crest=[peaks[0]];
      function split(a,b,depth) {
        if(!depth){ crest.push(b); return; }
        const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2+(r()-.5)*rough*(b[0]-a[0])];
        split(a,mid,depth-1); split(mid,b,depth-1);
      }
      for(let i=1;i<peaks.length;i++) split(peaks[i-1],peaks[i],4);
      poly(ctx,v(.2),[...crest,[1.1,-.36],[-1.1,-.36]]);
      for(let i=1;i<crest.length;i++) {
        const [x,y]=crest[i-1],[u,w]=crest[i], lit=w<y, l=.048+r()*.11;
        const tip=[(x+u)*.5+(lit ? 1 : -1)*l*(.15+r()*.5),Math.min(y,w)-l];
        poly(ctx,v(lit ? .38+r()*.08 : r()*.1),[[x,y],[u,w],tip]);
        if(y>.015) {
          const drop=Math.min(.9,(.2+r()*.6)*Math.min(1,y/.105));
          poly(ctx,v(lit ? .9+r()*.1 : .62+r()*.1),[[x,y],[u,w],
            [u+(tip[0]-u)*drop,w+(tip[1]-w)*drop],[x+(tip[0]-x)*.13,y+(tip[1]-y)*.13]]);
        }
      }
    }
    const layers=[
      mask('#f00',c=>ridge(c,[[-1.1,.19],[-.58,.02],[-.38,.19],[-.21,.07],[-.086,.17],[.005,.062],
        [.055,.118],[.15,.034],[.226,.132],[.33,.05],[.52,.2],[.72,.03],[1.1,.21]],.48)),
      mask('#0f0',c=>ridge(c,[[-1.1,.07],[-.57,.19],[-.34,.01],[-.257,.118],[-.231,.097],[-.161,.222],
        [-.115,.133],[-.098,.139],[-.038,.044],[.052,-.014],[.148,.061],[.174,.046],
        [.25,.17],[.35,.032],[.47,.182],[.54,.026],[.86,.18],[1.1,.081]],.36)),
      // Three hill lines, each edged with a row of tiny conifers.
      mask('#00f',c=>{
        for(let k=0;k<3;k++) {
          const crest=x=>-.068-k*.034+Math.min(.15,Math.abs(x-.045)*.37)+.021*Math.sin(22*x+k*3)+.008*Math.sin(51*x+k), line=[];
          for(let i=0;i<=550;i++) line.push([i*.004-1.1,crest(i*.004-1.1)]);
          const fill=v(.08+k*.42);
          poly(c,fill,[...line,[1.1,-.36],[-1.1,-.36]]);
          for(let x=-1.1;x<1.1;x+=.0045+r()*.006) {
            const y=crest(x)-.003, h=(.009+r()*.012)*(1+k*.35), w=h*.24;
            poly(c,fill,[[x-w,y],[x,y+h],[x+w,y]]);
          }
        }
      })];
    return texture(W,H,ctx=>{
      ctx.fillStyle='#000'; ctx.fillRect(0,0,W,H);
      ctx.globalCompositeOperation='lighter';
      for(const layer of layers) ctx.drawImage(layer,0,0);
      ctx.globalCompositeOperation='source-over';
    });
  }
  function panorama(scene) {
    const map=ranges(), u={map:{value:map}, time:{value:0}, gust:{value:0}};
    for(const k of ['top','mid','low','sunC','rockA','rockB','snowA','snowB','hill','haze']) u[k]={value:color('#ffffff')};
    for(const k of ['stars','clouds','rays']) u[k]={value:0};
    scene.background=color('#6868b9');
    const backdrop=new THREE.Mesh(new THREE.PlaneGeometry(484,242),new THREE.ShaderMaterial({uniforms:u, depthWrite:false,
      vertexShader:'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader:`
      precision highp float;
      uniform sampler2D map; uniform vec3 top,mid,low,sunC,rockA,rockB,snowA,snowB,hill,haze;
      uniform float stars,clouds,rays,time,gust; varying vec2 vUv;
      ${NOISE}
      float fbm(vec2 p){ return noise(p,999.)*.5+noise(p*2.1+7.,999.)*.28+noise(p*4.3+3.,999.)*.15+noise(p*9.1,999.)*.07; }
      vec3 stone(float m){ float t=(m-.3)/.7;
        vec3 c=mix(rockA,rockB,smoothstep(0.,.4,t)); c=mix(c,snowA,smoothstep(.47,.6,t)); return mix(c,snowB,smoothstep(.72,.95,t)); }
      void main(){
        vec2 p=vec2((vUv.x-.5)*2.2,(vUv.y-.32)*1.1), q=p-vec2(.132,.14);
        vec3 c=mix(low,mid,smoothstep(.02,.27,p.y)); c=mix(c,top,smoothstep(.2,.6,p.y));
        float d=length(q); vec2 dir=q/max(d,.001);
        if(stars>.01){ vec2 g=p*85., cell=floor(g), o=vec2(hash(cell),hash(cell+31.))*.7+.15; float h=hash(cell+77.);
          c+=stars*step(.86,h)*smoothstep(.13*h,.0,length(g-cell-o))*(.65+.35*sin(time*2.+h*90.))*smoothstep(.02,.2,p.y); }
        float beam=noise(dir*4.+time*.03,999.)*.6+noise(dir*9.-time*.04,999.)*.4;
        float halo=.36*exp(-d*7.)+.42*exp(-d*26.);
        c+=(1.-c*.55)*sunC*(halo*.75+rays*beam*beam*exp(-d*3.2)*.42);
        if(clouds>.01){ vec2 e=vec2(p.x*3.+time*.006,p.y*10.); float n=fbm(e), l=clamp((n-fbm(e+vec2(.22,.5)))*2.6+.5,0.,1.);
          float a=smoothstep(.66-clouds*.3,.86-clouds*.24,n)*smoothstep(.03,.15,p.y)*(1.-smoothstep(.55,.74,p.y));
          c=mix(c,mix(mix(top,mid,.65),mix(sunC,vec3(1.),.35),l*.8+.1),a*.85); }
        c=mix(c,mix(sunC,vec3(1.),.72),smoothstep(.0405,.0375,d));
        vec3 m=texture2D(map,vUv).rgb;
        float veil=smoothstep(.16,-.04,p.y);
        c=mix(c,mix(stone(m.r),mix(low,haze,.4),.42+.4*veil),smoothstep(.04,.28,m.r));
        c=mix(c,mix(stone(m.g),haze,.08+.6*veil),smoothstep(.04,.28,m.g));
        float t=clamp((m.b-.3)/.7,0.,1.);
        c=mix(c,mix(hill,haze,.52-.42*t),smoothstep(.04,.28,m.b));
        c+=sunC*exp(-d*7.)*.16;
        c=mix(c,haze,max(smoothstep(-.075,-.16,p.y),gust*.45*smoothstep(.3,0.,p.y)));
        gl_FragColor=vec4(c+(hash(gl_FragCoord.xy)-.5)/200.,1.);
      }`}));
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
    village.position.set(-15,-46.5,.3); village.renderOrder=-9; backdrop.add(village);
    return {backdrop, u, village};
  }

  /* ---------- model kit ---------- */
  // Everything beside the trail is built from these parts into one mesh per model, with light and shade baked
  // into the vertex colors. Each model is a single draw call and needs no lights.
  const SUN = new THREE.Vector3(.5,.78,.38).normalize(), COOL = color('#8d8fd6'), WARM = color('#fff3dd');
  function kit() {
    const pos=[], col=[], A=new THREE.Vector3(), B=new THREE.Vector3(), N=new THREE.Vector3();
    const lit=(c,n)=>{
      const k=Math.max(0,n.dot(SUN)), sky=.5+.5*n.y, shade=.5+.18*sky;
      return [0,1,2].map(i=>{ const h='rgb'[i]; return Math.min(1,c[h]*(shade*(.55+.45*COOL[h]/COOL.b)+k*.56*WARM[h])); });
    };
    const api={
      raw(a,b,c,ca,cb=ca,cc=ca){ pos.push(...a,...b,...c); for(const t of [ca,cb,cc]) col.push(...(t.isColor ? [t.r,t.g,t.b] : t)); },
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
        g.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); g.computeBoundingSphere();
        return g;
      }
    };
    return api;
  }

  // Conifers are stacked skirts of boughs. Snow lies on the upper side of each skirt, reaching further out as snow
  // rises from 0 (bare) to 1 (nearly buried), and never covers the shaded underside.
  function conifer(seed,{h,r:wide,tiers,green,trunk='#6b4636',tr=.14,snow=.4,taper=.78,lean=0,droop=.2,gap=0,round=0}) {
    const r=random(seed), k=kit(), n=16, pine=color(green), under=pine.clone().multiplyScalar(.42).lerp(color('#2c2a5c'),.25);
    const white=color('#fffdf8'), blue=color('#b9c4ef');
    const bend=y=>lean*Math.pow(y/h,1.6);
    k.tube([0,0,0],[bend(h*.4),h*.4,0],tr,tr*.7,trunk,{seg:7});
    for(let i=0;i<tiers;i++) {
      const t=i/tiers, low=h*(.13+t*.72), top=i===tiers-1 ? h : Math.min(h,low+h*(.42-.12*t)), shift=r()*TAU;
      const apex=[bend(top),top,0], skirt=[], edge=[], roof=[], cols=[];
      for(let j=0;j<n;j++) {
        const a=j*TAU/n+shift, tip=j%2, sun=.5+.5*Math.cos(a-.75), wind=lean ? 1+.35*Math.cos(a) : 1;
        // Gaps are missing or short boughs.
        const cut=gap && r()<gap ? .55 : 1;
        const rad=wide*(1-taper*t)*(.9+r()*.18)*(tip ? 1 : .74+round*.2)*wind*cut, y=low+(tip ? -droop*.35 : droop*.65)*(1-.4*t)+r()*.06;
        const x=bend(low)+Math.cos(a)*rad, z=Math.sin(a)*rad;
        skirt.push([x,y,z]);
        const f=snow<=0 ? 0 : Math.max(0,Math.min(.97,snow*1.05+(r()-.5)*(snow<.3 ? .75 : .3)));
        const on=q=>[apex[0]+(x-apex[0])*q,apex[1]+(y-apex[1])*q,z*q];
        const lip=.05+.13*snow, e=on(f*.99+.01), u=on(f*.95); u[1]+=f>.05 ? lip : 0;
        edge.push(e); roof.push(u);
        cols.push({needle:pine.clone().multiplyScalar(.72+sun*.5+t*.16+(tip ? .1 : -.08)).lerp(color('#ffe9a8'),sun*(tip ? .1 : .03)),
          root:pine.clone().multiplyScalar(.5+sun*.16+t*.12), cap:blue.clone().lerp(white,Math.min(1,.25+sun*.9)), rim:blue.clone().multiplyScalar(.82+sun*.16), f});
      }
      const crown=[apex[0],top+(snow>0 ? .05+.1*snow : 0),0];
      for(let j=0;j<n;j++) {
        const b=(j+1)%n, c=cols[j], e=cols[b];
        k.raw(skirt[j],apex,skirt[b],c.needle,c.root,e.needle);
        k.raw(skirt[j],skirt[b],[bend(low),low+.1,0],under);
        if(c.f>.05 || e.f>.05) {
          k.raw(roof[j],crown,roof[b],c.cap,white,e.cap);
          k.raw(edge[j],roof[j],edge[b],c.rim,c.cap,e.rim); k.raw(roof[j],roof[b],edge[b],c.cap,e.cap,e.rim);
        }
      }
    }
    return k.build();
  }
  // Bare trees: crooked limbs that fork, with snow lying along the top of the thicker ones.
  function bare(seed,{h,tr,bark,marks='',snow=0,crook=.3,limbs=9,twig=bark}) {
    const r=random(seed), k=kit(), stem=[[0,0,0]];
    for(let i=1;i<=5;i++) stem.push([stem[i-1][0]+(r()-.5)*crook,h*i/5,(r()-.5)*crook*.6]);
    const along=t=>{ const q=Math.min(4,Math.floor(t*5)), f=t*5-q; return stem[q].map((v,i)=>v+(stem[q+1][i]-v)*f); };
    for(let i=0;i<5;i++) k.tube(stem[i],stem[i+1],tr*(1-i*.17),tr*(1-(i+1)*.17)+.008,bark,{seg:7});
    if(marks) for(let i=0;i<13;i++) { const t=.05+i*.07, a=along(t), rad=tr*(1-t*.85)+.012; k.box(rad*1.5,.035+r()*.03,rad*1.5,a[0]+(r()-.5)*.03,a[1],a[2]+.012,marks,(r()-.5)*.3,r()*3); }
    const limb=(a,yaw,up,len,rad,depth)=>{
      const mid=[a[0]+Math.cos(yaw)*len*.55,a[1]+up*len*.45,a[2]+Math.sin(yaw)*len*.55];
      const yaw2=yaw+(r()-.5)*1.1, end=[mid[0]+Math.cos(yaw2)*len*.45,mid[1]+up*len*(.4+r()*.5),mid[2]+Math.sin(yaw2)*len*.45];
      k.tube(a,mid,rad,rad*.7,twig,{seg:5}); k.tube(mid,end,rad*.7,.008,twig,{seg:5});
      if(snow && rad>.02) { const lift=q=>[q[0],q[1]+rad*.8,q[2]]; k.tube(lift(a),lift(mid),rad*.95,rad*.8,'#ffffff',{seg:5}); }
      if(depth) for(const s of [-1,1]) limb(mid,yaw+s*(.5+r()*.6),up*.9+.15,len*(.4+r()*.2),rad*.5,depth-1);
    };
    for(let i=0;i<limbs;i++) { const t=.34+.62*i/limbs; limb(along(t),i*2.4+r()*.8,.35+r()*.75,h*(.36-.22*t)*(.8+r()*.4),tr*(.46-.24*t),i<limbs*.7 ? 1 : 0); }
    if(snow) k.ball(0,.02,0,tr*3,.13,tr*3,'#ffffff',{ws:9,hs:4});
    return k.build();
  }
  // Sixteen trees from eight designs. Instances also vary in height, width, lean and turn.
  const TREES = [
    ()=>conifer(311,{h:3.7,r:1.12,tiers:6,green:'#1f7a5c',snow:.24}),                                   // 0 classic, light snow
    ()=>conifer(338,{h:3.9,r:1.08,tiers:6,green:'#1b6a70',snow:.52}),                                   // 1 classic, blue-green
    ()=>conifer(365,{h:3.3,r:1.1,tiers:5,green:'#348a4a',snow:.1}),                                     // 2 classic, bright evergreen
    ()=>conifer(392,{h:3.6,r:1.22,tiers:5,green:'#2a6f68',snow:.98,droop:.34,round:.6}),                // 3 heavy snow, almost buried
    ()=>conifer(419,{h:3.9,r:1.18,tiers:6,green:'#22636b',snow:.8,droop:.3,round:.4}),                  // 4 heavy snow
    ()=>conifer(446,{h:4.9,r:.74,tiers:9,green:'#17594d',snow:.36,taper:.8,trunk:'#544048'}),           // 5 skinny fir
    ()=>conifer(473,{h:4.7,r:.72,tiers:8,green:'#5b8278',snow:.74,taper:.78,trunk:'#77706f'}),          // 6 skinny fir, gray-green
    ()=>conifer(500,{h:2.25,r:1.3,tiers:4,green:'#5c9f48',snow:.2,taper:.62,round:1,trunk:'#8a5a3c'}),  // 7 short and bushy
    ()=>conifer(527,{h:2.4,r:1.26,tiers:4,green:'#2f8f5e',snow:.5,taper:.62,round:1,trunk:'#8a4a34'}),  // 8 bushy, medium snow
    ()=>conifer(554,{h:5.6,r:1.62,tiers:8,green:'#1c5f43',snow:.22,tr:.3,taper:.82}),                   // 9 giant evergreen
    ()=>conifer(581,{h:5.9,r:1.66,tiers:8,green:'#143f3b',snow:.5,tr:.32,taper:.82,trunk:'#46323a'}),   // 10 giant, nearly black
    ()=>conifer(608,{h:3.7,r:1,tiers:6,green:'#3b7a7c',snow:.62,lean:.85,gap:.2,trunk:'#77706f'}),      // 11 windblown
    ()=>bare(635,{h:3.5,tr:.17,bark:'#7a6f78',snow:1,crook:.55}),                                       // 12 dead, gray with snow
    ()=>bare(662,{h:3.9,tr:.19,bark:'#54393a',crook:.7,limbs:10}),                                      // 13 dead, dark and twisted
    ()=>bare(689,{h:4.2,tr:.1,bark:'#f4eee6',marks:'#2c2838',twig:'#8d6f64',crook:.16,limbs:12}),       // 14 birch
    ()=>bare(716,{h:4,tr:.1,bark:'#f1ece8',marks:'#2c2838',twig:'#a08a84',snow:1,crook:.2,limbs:11})    // 15 birch, light snow
  ];
  // Which trees grow in each section. Repeats make a tree more common.
  const FORESTS = {
    summit:[0,0,2,2,7,8,1,14,4], forest:[5,5,9,0,1,10,5,8,9,15], canyon:[4,3,6,11,6,11], resort:[2,2,7,0,8,14,1],
    avalanche:[4,3,11,12,6,13], night:[10,10,12,13,4,3,5]
  };

  // Feathered contact and directional shadows avoid a second render of the whole slope.
  function shadeMap(tree) {
    return texture(128,128,(c,w,h)=>{
      if(tree) {
        const falloff=c.createLinearGradient(0,0,0,h);
        falloff.addColorStop(0,'#ffffff');
        falloff.addColorStop(1,'rgba(255,255,255,.12)');
        c.fillStyle=falloff;
        c.beginPath(); c.moveTo(61,5);
        for(const s of [-1,1]) {
          for(let i=0;i<4;i++){
            const k=s<0?i:3-i, y=12+k*24, half=48-k*10;
            if(s<0){ c.lineTo(64-half,y); c.lineTo(64-half*.55,y+25); }
            else { c.lineTo(64+half*.55,y+25); c.lineTo(64+half,y); }
          }
          if(s<0)c.lineTo(64,126);
        }
        c.closePath(); c.fill();
      } else {
        const grad=c.createRadialGradient(64,64,0,64,64,64);
        grad.addColorStop(0,'white'); grad.addColorStop(.45,'rgba(255,255,255,.65)');
        grad.addColorStop(1,'rgba(255,255,255,0)');
        c.fillStyle=grad; c.fillRect(0,0,w,h);
      }
    });
  }

  // Snow with wind-shaped drifts, sparkle, groomed lines near the rider and a warm path of light toward the sun.
  // offset scrolls the pattern with the ground; the banks move their own mesh, so theirs stays fixed.
  const SNOW = {offset:{value:0}, time:{value:0}, sun:{value:color('#ffdfbb')}, shade:{value:color('#a9b2ea')}};
  function snowMaterial(options, flat) {
    const m=new THREE.MeshBasicMaterial(options);
    m.onBeforeCompile=s=>{
      Object.assign(s.uniforms,{uOffset:SNOW.offset,uTime:SNOW.time,uSun:SNOW.sun,uShade:SNOW.shade});
      s.vertexShader='varying vec3 vSnow; varying float vFar;\n'+s.vertexShader.replace('#include <project_vertex>',
        `#include <project_vertex>
        vFar=-mvPosition.z; vSnow=vec3(position.x,${flat ? 'position.y,position.y+86.' : 'position.z,vFar'});`);
      s.fragmentShader=`uniform float uOffset,uTime; uniform vec3 uSun,uShade; varying vec3 vSnow; varying float vFar;
        ${NOISE}
        float drift(vec2 p){ return noise(vec2(p.x*.42,p.y*.2),30.)*.65+noise(vec2(p.x*1.25+4.,p.y*.6),90.)*.35; }
        `+s.fragmentShader.replace('#include <fog_fragment>',`
        vec2 g=vec2(vSnow.x,${flat ? 'vSnow.y+uOffset' : 'vSnow.y'}); g.y=mod(g.y,150.);
        float lift=drift(g)-drift(g+vec2(.55,.9)), near=smoothstep(26.,5.,vFar);
        vec3 snow=gl_FragColor.rgb;
        snow=mix(snow,snow*uShade*1.08,clamp(-lift*2.1,0.,.62));
        snow+=uSun*clamp(lift*.55,0.,.12);
        ${flat ? `float groom=sin(g.x*34.)*.5+.5; snow*=1.-.05*groom*near*smoothstep(5.6,4.6,abs(g.x));
        float path=exp(-pow((vSnow.x-.13*vSnow.z)/(1.6+.11*vSnow.z),2.))*smoothstep(6.,60.,vSnow.z);
        snow+=uSun*path*.1;` : ''}
        vec2 cell=floor(g*vec2(9.,8.)); float h=hash(cell);
        float spark=step(.965,h)*smoothstep(.34,.0,length(fract(g*vec2(9.,8.))-.5))*(.35+.65*sin(uTime*3.+h*700.+vFar*2.2));
        snow+=max(0.,spark)*smoothstep(24.,7.,vFar)*.55*(uSun*.5+.5);
        gl_FragColor.rgb=snow;
        #include <fog_fragment>`);
    };
    return m;
  }

  function snowfield(world) {
    const r=random(455);
    const map=texture(512,512,(c,w,h)=>{
      c.fillStyle='#f4f2fc'; c.fillRect(0,0,w,h);
      // Wrap broad wind streaks at the texture edges.
      for(let i=0;i<1800;i++){
        const x=r()*w, y=r()*h, rx=.4+r()**4*16, ry=rx*(1.6+r()*3);
        c.fillStyle=r()<.5?'rgba(147,149,203,.058)':'rgba(255,255,255,.23)';
        for(const u of [x,x+(x<w/2?w:-w)])for(const v of [y,y+(y<h/2?h:-h)]){
          if(u < -ry || u>w+ry || v < -ry || v>h+ry) continue;
          c.beginPath(); c.ellipse(u,v,rx,ry,.15,0,TAU); c.fill();
        }
      }
      for(let i=0;i<9600;i++){
        c.fillStyle=i%3?'rgba(135,137,193,.13)':'#ffffff';
        c.fillRect(r()*w,r()*h,.65+r(),.8+r()*2);
      }
    });
    map.wrapS=map.wrapT=THREE.RepeatWrapping; map.repeat.set(9,20);
    const ground=new THREE.PlaneGeometry(90,200,90,1);
    const tint=[];
    for(let i=0;i<ground.attributes.position.count;i++){
      const x=ground.attributes.position.getX(i);
      const c=color('#fffefe').lerp(color('#b3b5de'), Math.min(1,Math.max(0,(Math.abs(x)-3)/6)));
      tint.push(c.r,c.g,c.b);
    }
    ground.setAttribute('color',new THREE.Float32BufferAttribute(tint,3));
    const surface=new THREE.Mesh(ground,snowMaterial({map,vertexColors:true},true));
    surface.rotation.x=-Math.PI/2; surface.position.z=-86; world.add(surface);
    return {map, material:surface.material};
  }

  // Two copies of a continuous snowbank. Its inner edge stays outside the poles.
  function banks(world, span) {
    const positions=[], colors=[], indices=[];
    for(const side of [-1,1]){
      const start=positions.length/3, n=100;
      for(let i=0;i<=n;i++) {
        const t=TAU*i/n, z=span*i/n;
        const x=6.3+.27*Math.sin(8*t)+.12*Math.cos(13*t);
        const height=.74+.31*Math.sin(7*t)+.17*Math.cos(11*t);
        const profile=[[x,-.03,'#dbdbf1'],[x+.7,height*.69,side>0?'#d1ceed':'#f5eef6'],
          [x+1.5,height,'#fff7ed'],[x+2.1,height*.91,'#ece8fc'],[13,height*1.2,'#b4badb'],
          [21,2+height*2,'#d2d4ed'],[35,5+height*3,'#b6b7dc']];
        const stride=profile.length;
        for(let j=0;j<stride;j++) {
          const [dx,y,tint]=profile[j], c=color(tint);
          positions.push(side*dx,y,z); colors.push(c.r,c.g,c.b);
          if(i && j){
            const v=start+i*stride+j;
            indices.push(v-stride-1,v-stride,v,v-stride-1,v,v-1);
          }
        }
      }
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3)); g.setIndex(indices);
    const m=snowMaterial({vertexColors:true,side:THREE.DoubleSide},false);
    const sections=[new THREE.Mesh(g,m), new THREE.Mesh(g,m)];
    world.add(...sections);
    return {material:m, move(offset){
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
    const tint=t=>color('#3f78d6').lerp(color('#d2f3ff'),Math.max(0,Math.min(1,t)));
    for(let i=0;i<rows;i++) for(let j=0;j<n;j++) {
      const b=(j+1)%n, p=grid[i][j], q=grid[i][b], u=grid[i+1][b], v=grid[i+1][j], hue=()=>tint(i/rows*.62+r()*.42-.04);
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
  function props(world, span, r, soft) {
    const flat=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}), lamp=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    const sets=[], set=(key,geo,material,entries)=>{
      const mesh=new THREE.InstancedMesh(geo,material,entries.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled=false; world.add(mesh);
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
    for(let i=0;i<6;i++) { const side=i%2 ? -1 : 1; homes.push({x:side*(11.6+r()*2.4), y:.9, z:i*span/6+r()*6, scale:1+r()*.35, turn:-side*(.35+r()*.35)}); }
    set('resort',wood,flat,homes); set('resort',glass,lamp,homes);
    const gate=kit(); gate.tube([0,0,0],[0,1.7,0],.035,.03,'#3a4250',{seg:6}); gate.quad([.02,1.15,0],[.02,1.15,.75],[.02,1.65,.75],[.02,1.65,0],'#ffffff');
    const flags=[]; for(let i=0;i<14;i++) flags.push({x:(i%2 ? -1 : 1)*6.7, y:.3, z:i*span/14, scale:1, turn:0});
    // Tinted per flag, so these need their own material: sharing one with untinted instances breaks drawing for good.
    const flag=set('resort',gate.build(),new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}),flags); flags.forEach((_,i)=>flag.mesh.setColorAt(i,color(i%4<2 ? '#ff5a2a' : '#3d7bea')));
    const bulbs=kit(), wire=kit(); wire.tube([0,0,0],[0,3.3,0],.05,.04,'#5b4038',{seg:5});
    for(let i=0;i<12;i++) { const at=t=>[0,3.3-Math.sin(Math.PI*t)*.75,t*12.5], a=at(i/12), b=at((i+1)/12); wire.tube(a,b,.014,.014,'#2b2f3a',{seg:3}); if(i) bulbs.ball(0,a[1]-.09,a[2],.085,.1,.085,['#ffd86b','#ff7a5c','#7fe3ff','#ffd86b'][i%4],{ws:6,hs:4}); }
    const strings=[]; for(let i=0;i<24;i++) strings.push({x:(i%2 ? -1 : 1)*6.35, z:Math.floor(i/2)*12.5, scale:1, turn:0});
    set('resort',wire.build(),flat,strings); set('resort',bulbs.build(),lamp,strings);
    // Drifts and boulders soften the edge of the trail everywhere.
    const mound=kit(); mound.ball(0,0,0,1,.42,.8,'#fdfcff',{ws:12,hs:6,rough:.12});
    const drifts=[]; for(let i=0;i<40;i++) drifts.push({x:(i%2 ? -1 : 1)*(6.3+r()*1.5), y:-.04, z:(i+r())*span/40, scale:.55+r()*1.1, turn:r()*3});
    set('',mound.build(),flat,drifts);
    const stone=kit(); stone.ball(0,.3,0,.85,.7,.75,'#8d86ad',{ws:8,hs:5,rough:.35,snow:.42,flat:true,seed:5}); stone.ball(.8,.1,.3,.45,.4,.42,'#7a7399',{ws:7,hs:4,rough:.35,snow:.45,flat:true,seed:9});
    const stones=[]; for(let i=0;i<12;i++) stones.push({x:(i%2 ? -1 : 1)*(7.1+r()*3), y:.25, z:(i+r())*span/12, scale:.6+r()*.8, turn:r()*3});
    set('',stone.build(),flat,stones);
    // Snow machines throw powder over the banks.
    const gun=kit(); gun.tube([0,0,0],[0,1.35,0],.09,.07,'#3a4250',{seg:6}); for(const s of [-1,0,1]) gun.tube([0,.25,0],[s*.6,0,s ? -.3 : .6],.05,.04,'#3a4250',{seg:5});
    gun.tube([-.35,1.55,0],[.5,1.95,0],.3,.4,'#ffb02e',{seg:12}); gun.tube([.42,1.91,0],[.56,1.98,0],.42,.42,'#ffffff',{seg:12}); gun.tube([-.4,1.52,0],[-.35,1.55,0],.2,.3,'#d9761c',{seg:12,cap:'#5a3426'});
    const guns=[]; for(let i=0;i<4;i++) { const side=i%2 ? -1 : 1; guns.push({x:side*8.1, y:.75, z:i*span/4+20+r()*8, scale:1.15, turn:side>0 ? Math.PI : 0, side}); }
    set('guns',gun.build(),flat,guns);
    const mist=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:soft,transparent:true,opacity:.42,depthWrite:false}),guns.length*7);
    mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mist.frustumCulled=false; world.add(mist);

    // One chairlift crosses the trail per loop in the resort. Its towers stand well outside the trail and the chairs hang
    // above the highest jump, so nothing here can touch the rider. Another line runs up the right bank.
    const lift=new THREE.Group(), steel=new THREE.MeshBasicMaterial({color:0x4d5470});
    for(const s of [-1,1]) {
      const tower=new THREE.Mesh(new THREE.CylinderGeometry(.16,.24,8.6,8),steel); tower.position.set(s*10.5,4.3,0); lift.add(tower);
      const arm=new THREE.Mesh(new THREE.BoxGeometry(.25,.25,2.4),steel); arm.position.set(s*10.5,8.5,0); lift.add(arm);
    }
    for(const z of [-1,1]) { const cable=new THREE.Mesh(new THREE.BoxGeometry(21,.05,.05),steel); cable.position.set(0,8.45,z); lift.add(cable); }
    const seats=[['#ff5a3c','#ffd23f','#3aa6ff','#ffffff'],['#8a4fff','#33d1a0','#ff4f8b','#2b2f3a'],['#ffb02e','#e8402a','#25c2d1','#ffd23f']].map(([a,b,c,d])=>{
      const k=kit(); k.tube([0,0,0],[0,-1.05,-.12],.035,.035,'#4d5470',{seg:5}); for(const s of [-1,1]) k.tube([0,-1.05,-.12],[s*.66,-1.5,-.22],.035,.035,'#4d5470',{seg:5});
      k.box(1.4,.1,.5,0,-2.05,.02,'#e8562a'); k.box(1.4,.55,.09,0,-1.75,-.24,'#ff7044'); person(k,-.33,-2.08,0,a,b,true); person(k,.33,-2.08,0,c,d,true); return k.build(); });
    const chairs=[]; for(let i=0;i<4;i++) { const c=new THREE.Mesh(seats[i%3],flat); c.position.set(0,8.45,i%2 ? 1 : -1); lift.add(c); chairs.push(c); }
    lift.visible=false; world.add(lift);
    const pylon=kit(); pylon.tube([0,0,0],[0,7.2,0],.2,.13,'#5a6284',{seg:8}); pylon.box(2.1,.2,.26,0,7.2,0,'#4d5470'); for(const s of [-1,1]) { pylon.box(.3,.16,1.1,s*.95,7.32,0,'#ffb02e'); pylon.box(.035,.035,span/4,s*.95,7.24,-span/8,'#39405e'); }
    const towers=[]; for(let i=0;i<4;i++) towers.push({x:9.3, y:0, z:i*span/4+9, scale:1, turn:0});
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
    return {lift, chairs, sets, guns, mist, riders, ha, birds, material:flat, steel};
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
        const x=w*(.15+r()*.7), y=h*(.35+r()*.5), rad=10+r()*34, g=c.createRadialGradient(x,y,0,x,y,rad);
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
    const {backdrop,u:air,village}=panorama(scene), snow=snowfield(world), bank=banks(world,span);
    const soft=softDot(128,[[0,1],[.45,.65],[1,0]]);
    const needles=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    // Treetops sway. sway.y is the strength, so Reduce Motion can hold them still.
    const sway={value:new THREE.Vector2()};
    needles.onBeforeCompile=s=>{
      s.uniforms.uSway=sway;
      s.vertexShader='uniform vec2 uSway;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        #ifdef USE_INSTANCING
          float phase=instanceMatrix[3].x*1.7;
        #else
          float phase=modelMatrix[3].x*1.7;
        #endif
        transformed.x+=sin(uSway.x*1.6+phase)*uSway.y*position.y*position.y*.006;`);
    };
    const shapes=TREES.map(make=>make());
    const shade=new THREE.MeshBasicMaterial({map:shadeMap(true),color:0x6a6fbe,
      transparent:true,opacity:.32,depthWrite:false});
    // The sun is up the trail on the right. Extend shadows toward the lower left.
    const shadow=new THREE.PlaneGeometry(2.45,4.7);
    shadow.rotateX(-Math.PI/2); shadow.translate(0,.015,2.15); shadow.rotateY(-.99);
    // Obstacle trees use the same models. Children are the tree, which leans and shakes, and its shadow.
    function tree(shape) {
      const g=new THREE.Group();
      g.add(new THREE.Mesh(shapes[shape],needles),new THREE.Mesh(shadow,shade));
      return g;
    }
    const pickTree=(mix,k)=>{ const list=FORESTS[mix] || FORESTS.summit; return list[Math.floor(Math.abs(k)*list.length)%list.length]; };
    const r=random(369), count=112, slots=[];
    function batch(geo,material,n) {
      const mesh=new THREE.InstancedMesh(geo,material,n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled=false; world.add(mesh); return mesh;
    }
    const shadows=batch(shadow,shade,count), stands=shapes.map(shape=>batch(shape,needles,count));
    for(let i=0;i<count;i++) {
      const side=i%2 ? -1 : 1, x=7.7+r()**1.7*17;
      slots.push({x:x*side, y:Math.max(0,(x-13)*.21), z:(i+r())*span/count, scale:(.72+r()*.75+(x>13 ? .3 : 0)),
        w:.86+r()*.3, h:.84+r()*.4, lean:(r()-.5)*.17, turn:(r()-.5)*1.1, pick:r()});
    }
    const extra=props(world,span,random(733),soft), fx=effects(backdrop,world);
    const matrix=new THREE.Matrix4(), at3=new THREE.Vector3(), rot=new THREE.Quaternion(), euler=new THREE.Euler(), size=new THREE.Vector3();
    const place=(mesh,i,x,y,z,sx,sy=sx,sz=sx,turn=0,lean=0,pitch=0)=>{
      mesh.setMatrixAt(i,matrix.compose(at3.set(x,y,z),rot.setFromEuler(euler.set(pitch,turn,lean)),size.set(sx,sy,sz)));
    };
    let offset=0, laughT=0, laughAt=0, liftNear=false;
    function scroll(d) {
      offset=(offset+d)%span;
      snow.map.offset.y=offset/10; SNOW.offset.value=offset;
      bank.move(offset);
    }
    // Place the instanced scenery for a rider at course distance dist. at(course) returns the section's scenery:
    // tree scale and mix, and which props stand there.
    function view(dist, at, time=0, still=true) {
      SNOW.time.value=still ? 0 : time; air.time.value=still ? 0 : time; sway.value.set(time,still ? 0 : 1);
      for(const mesh of stands) mesh.count=0;
      for(let i=0;i<count;i++) {
        const e=slots[i], depth=(e.z+offset)%span-span+14, course=dist-depth, here=at(course), k=e.scale*here.trees;
        // The lift line needs a clear strip on the right bank.
        const x=here.lift && e.x>7 && e.x<11.4 ? e.x+4 : e.x;
        // Each slot grows a different tree on every loop.
        const mesh=stands[pickTree(here.mix,(e.pick+(Math.floor(course/span)+1)*.382)%1)];
        place(mesh,mesh.count++,x,e.y,depth,k*e.w,k*e.h,k*e.w,e.turn,e.lean);
        place(shadows,i,x,0,depth,k*e.w);
      }
      for(const mesh of stands) { mesh.visible=mesh.count>0; mesh.instanceMatrix.needsUpdate=true; }
      shadows.instanceMatrix.needsUpdate=true;
      for(const {key,mesh,entries} of extra.sets) {
        let any=false;
        for(let i=0;i<entries.length;i++) {
          const e=entries[i], depth=(e.z+offset)%span-span+14, k=!key || at(dist-depth)[key] ? e.scale : 0;
          if(k) any=true;
          place(mesh,i,e.x,e.y||0,depth,k,k,k,e.turn);
        }
        mesh.visible=any; mesh.instanceMatrix.needsUpdate=true;
      }
      // Powder arcs from each machine toward the trail edge, fading as it spreads.
      extra.guns.forEach((g,i)=>{
        const depth=(g.z+offset)%span-span+14, on=at(dist-depth).guns ? 1 : 0;
        for(let j=0;j<7;j++) { const t=((still ? 0 : time*.55)+j/7)%1; place(extra.mist,i*7+j,g.x-g.side*(.7+t*3.4),2.9+t*1.9-t*t*3.1,depth+.1*j,on*(.7+t*3)); }
      });
      extra.mist.instanceMatrix.needsUpdate=true;
      const laughing=laughT>0 ? Math.min(1,laughT*2) : 0, seconds=still ? 0 : time;
      let bubbles=0; liftNear=false;
      extra.riders.forEach(({mesh,list},v)=>{
        list.forEach((e,i)=>{
          const depth=(e.z+offset+span-seconds*1.6%span)%span-span+14, on=at(dist-depth).lift ? 1 : 0;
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
      extra.lift.visible=!!at(dist-liftDepth).resort;
      extra.lift.position.z=liftDepth;
      if(extra.lift.visible) extra.chairs.forEach((c,k)=>{ c.position.x=(still ? k*5.2 : (time*2.2+k*5.2)%20.8)-10.4; });
    }
    // People on the lift laugh when the rider crashes. Returns whether anyone is close enough to be heard.
    function laugh() { laughT=1.9; return liftNear; }
    // Multiply the unlit scenery by the section palette (night dims the snow and pines).
    function tint(ground, pines) {
      snow.material.color.copy(ground); bank.material.color.copy(ground);
      extra.material.color.copy(ground); extra.steel.color.setRGB(.3*ground.r,.33*ground.g,.44*ground.b);
      extra.mist.material.color.copy(ground); needles.color.copy(pines);
    }
    // Color the sky, peaks and snow light from the section palette.
    function paint(P, haze, gust, hot=false) {
      for(const k of ['top','mid','low','sunC','rockA','rockB','snowA','snowB','hill']) air[k].value.copy(P[k]);
      for(const k of ['stars','clouds','rays']) air[k].value=P[k];
      if(hot) air.clouds.value=0;   // the costliest part of the sky; dropped when the phone runs hot
      air.haze.value.copy(haze); air.gust.value=gust;
      SNOW.sun.value.copy(P.sunC); SNOW.shade.value.copy(P.shade);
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
    return {tree,pickTree,model,cliff,person,soft,scroll,view,tint,paint,sky,laugh,backdrop,fx,props:extra};
  }
  return {build,softDot};
})();
