// Fall Line Yeti • offline scenery. Build the artwork once, then scroll the near field.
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

  // A painted panorama in perspective. Coordinates here are slopes from the horizon,
  // so the disc stays round and the ridge moves with the camera's pitch and roll.
  function panorama(scene) {
    const r = random(578);
    const sky = texture(2048, 1024, (ctx, w, h) => {
      const size = w / 2.2;
      ctx.translate(w / 2, h * .68);
      ctx.scale(size, -size);
      function poly(fill, points) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        for (const [x,y] of points) ctx.lineTo(x,y);
        ctx.closePath(); ctx.fill();
      }
      const wash = ctx.createLinearGradient(0,.74,0,-.17);
      for (const [at,c] of [[0,'#6868b9'],[.37,'#a89adb'],[.55,'#e6afcd'],
        [.71,'#ffccaa'],[.82,'#ffe6cd'],[1,'#d6cce1']]) wash.addColorStop(at,c);
      ctx.fillStyle = wash; ctx.fillRect(-1.1,-.36,2.2,1.12);
      const sx = .132, sy = .133;
      const glow = ctx.createRadialGradient(sx,sy,0,sx,sy,.31);
      glow.addColorStop(0,'#fff7d8'); glow.addColorStop(.24,'rgba(255,217,161,.68)');
      glow.addColorStop(1,'rgba(255,176,146,0)');
      ctx.fillStyle = glow; ctx.fillRect(-.2,-.2,.67,.67);
      ctx.fillStyle = '#fffbe1'; ctx.beginPath(); ctx.arc(sx,sy,.036,0,TAU); ctx.fill();
      for (let i=0; i<42; i++) {
        const x=r()*1.6-.8, y=.08+r()*.34, a=.025+r()*.19, b=.001+r()*.007;
        poly('rgba(255,239,217,.34)', [[x-a,y],[x-a*.25,y+b],[x,y+b*1.6],[x+a,y+b*.45],[x+a*.4,y-b*.4]]);
      }

      // Subdivide the crests, then split each face into sunlit snow and cool gullies.
      function ridge(peaks, palette, rough) {
        const crest = [peaks[0]];
        function split(a,b,depth) {
          if (!depth) { crest.push(b); return; }
          const mid = [(a[0]+b[0])/2, (a[1]+b[1])/2 + (r()-.5)*rough*(b[0]-a[0])];
          split(a,mid,depth-1); split(mid,b,depth-1);
        }
        for (let i=1; i<peaks.length; i++) split(peaks[i-1],peaks[i],4);
        poly(palette[0], [...crest,[1.1,-.36],[-1.1,-.36]]);
        for (let i=1; i<crest.length; i++) {
          const [x,y] = crest[i-1], [u,v] = crest[i];
          const lit = v < y, l = .048 + r()*.11;
          const tip = [(x+u)*.5 + (lit ? 1 : -1)*l*(.15+r()*.5), Math.min(y,v)-l];
          poly(lit ? palette[1] : palette[2], [[x,y],[u,v],tip]);
          if (y > .015) {
            const drop = Math.min(.85, (.15+r()*.55)*Math.min(1,y/.115));
            poly(lit ? palette[3] : palette[4], [[x,y],[u,v],
              [u+(tip[0]-u)*drop,v+(tip[1]-v)*drop], [x+(tip[0]-x)*.13,y+(tip[1]-y)*.13]]);
          }
        }
      }
      ridge([[-1.1,.19],[-.58,.02],[-.38,.18],[-.21,.07],[-.086,.153],[.005,.062],
        [.055,.108],[.15,.034],[.226,.122],[.33,.05],[.52,.18],[.72,.03],[1.1,.21]],
        ['#bf9fc3','#efbaba','#ac97c1','#ffe1ca','#ecd3db'],.48);
      ridge([[-1.1,.07],[-.57,.19],[-.34,.01],[-.257,.118],[-.231,.097],[-.161,.205],
        [-.115,.133],[-.098,.139],[-.038,.044],[.052,-.014],[.148,.061],[.174,.046],
        [.25,.161],[.35,.032],[.47,.182],[.54,.026],[.86,.18],[1.1,.081]],
        ['#8b82b4','#ba9dbc','#7574a8','#ffe6d9','#cfc6e6'],.36);
      const mist = ctx.createLinearGradient(0,.11,0,-.075);
      mist.addColorStop(0,'rgba(251,210,203,0)'); mist.addColorStop(1,'#e6c6d3');
      ctx.fillStyle = mist; ctx.fillRect(-1.1,-.36,2.2,.47);
      for (let k=0; k<3; k++) {
        const line = [];
        for (let i=0;i<=1100;i++) {
          const x=i*.002-1.1;
          const y=-.068-k*.036 + Math.min(.15,Math.abs(x-.045)*.37)
            + .021*Math.sin(22*x+k*3) + .008*Math.sin(51*x+k) + r()*.009;
          line.push([x,y]);
        }
        poly(['#a79ac2','#8e89b4','#736f9b'][k], [...line,[1.1,-.36],[-1.1,-.36]]);
      }
      const haze = ctx.createLinearGradient(0,-.047,0,-.154);
      haze.addColorStop(0,'rgba(231,220,237,0)'); haze.addColorStop(1,'#e7dced');
      ctx.fillStyle=haze; ctx.fillRect(-1.1,-.36,2.2,.32);
    });
    scene.background = color('#6868b9');
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(484,242),
      new THREE.MeshBasicMaterial({map:sky, fog:false, depthWrite:false}));
    backdrop.position.set(0, .18*242, -220);
    backdrop.renderOrder = -10;
    scene.add(backdrop);
    return backdrop;
  }

  // One vertex-colored mesh per spruce type, shared by scenery and collision trees.
  function spruce(variant) {
    const r=random(310+variant*27), points=[], colors=[];
    function tri(a,b,c,tint) {
      points.push(...a,...b,...c);
      for(let k=0;k<3;k++) colors.push(tint.r,tint.g,tint.b);
    }
    const n=14, tiers=4+variant%2, height=[3.35,3.85,3.05][variant];
    const pine=color(['#26615d','#255666','#356a66'][variant]);
    const trunk=color('#593e4b');
    function ring(rad,y,angle) { return [Math.cos(angle)*rad,y,Math.sin(angle)*rad]; }
    for(let i=0;i<7;i++) {
      const a=TAU*i/7, b=TAU*(i+1)/7;
      const p=ring(.15,0,a), q=ring(.15,0,b), u=ring(.105,1,a), v=ring(.105,1,b);
      tri(p,u,q,trunk); tri(u,v,q,trunk);
    }
    for(let k=0;k<tiers;k++) {
      const t=k/tiers, shift=r()*.8, low=.34+t*(height-.75);
      const apex=[.085*Math.sin(shift*6), Math.min(height,low+1.5-t*.42),0];
      if(k===tiers-1) apex[1]=height;
      const skirt=[], snow=[], lip=[];
      for(let j=0;j<n;j++) {
        const a=j*TAU/n+shift, tip=j%2;
        const rad=(1.02-.76*t)*(.93+r()*.1)*(tip?1:.74);
        const y=low+r()*.095+(tip?0:.19);
        skirt.push(ring(rad,y,a));
        lip.push(ring(rad*.91,y+.18+r()*.065,a));
        snow.push(ring(rad*.92,y+.255+r()*.06,a));
      }
      for(let j=0;j<n;j++) {
        const b=(j+1)%n, light=.5+.5*Math.cos((j+.5)*TAU/n+shift+.55);
        const needles=pine.clone().multiplyScalar(.72+light*.35+t*.22+r()*.07);
        const shade=color('#acaed2').lerp(color('#f5e3e4'),light);
        const cap=color('#ccd1ec').lerp(color('#fff8ed'),light*.95+r()*.05);
        tri(skirt[j],apex,skirt[b],needles);
        tri(lip[j],snow[j],lip[b],shade); tri(snow[j],snow[b],lip[b],shade);
        tri(snow[j],apex,snow[b],cap);
        tri(skirt[j],skirt[b],[0,low+.06,0],pine.clone().multiplyScalar(.62));
      }
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    return g;
  }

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
    const surface=new THREE.Mesh(ground,new THREE.MeshBasicMaterial({map,vertexColors:true}));
    surface.rotation.x=-Math.PI/2; surface.position.z=-86; world.add(surface);
    return map;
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
    const m=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    const sections=[new THREE.Mesh(g,m), new THREE.Mesh(g,m)];
    world.add(...sections);
    return offset=>{
      sections[0].position.z=14+offset-span;
      sections[1].position.z=14+offset-span*2;
    };
  }

  function build(scene,world,span) {
    const backdrop=panorama(scene), snow=snowfield(world), moveBanks=banks(world,span);
    const soft=shadeMap(false);
    const needles=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    const shapes=[0,1,2].map(spruce);
    const shade=new THREE.MeshBasicMaterial({map:shadeMap(true),color:0x7777b5,
      transparent:true,opacity:.26,depthWrite:false});
    // The sun is up the trail on the right. Extend shadows toward the lower left.
    const shadow=new THREE.PlaneGeometry(2.45,4.7);
    shadow.rotateX(-Math.PI/2); shadow.translate(0,.015,2.15); shadow.rotateY(-.99);
    function tree(variant) {
      const g=new THREE.Group();
      g.add(new THREE.Mesh(shapes[variant],needles),new THREE.Mesh(shadow,shade));
      return g;
    }
    const r=random(369), batches=[], count=32;
    function batch(geo,material,n) {
      const mesh=new THREE.InstancedMesh(geo,material,n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled=false; world.add(mesh); return mesh;
    }
    const shadows=batch(shadow,shade,count*3);
    for(const shape of shapes) {
      const trees=batch(shape,needles,count), entries=[];
      for(let i=0;i<count;i++){
        const side=i%2 ? -1 : 1, x=7.5+r()**1.8*17;
        const scale=.8+r()*1.15+(x>13 ? .35 : 0);
        entries.push({x:x*side, y:Math.max(0,(x-13)*.21), z:(i+r())*span/count, scale});
      }
      batches.push({trees,entries});
    }
    const matrix=new THREE.Matrix4();
    let offset=0;
    function scroll(d) {
      offset=(offset+d)%span;
      snow.offset.y=offset/10;
      moveBanks(offset);
      let j=0;
      for(const {trees,entries} of batches) {
        for(let i=0;i<count;i++){
          const {x,y,z,scale}=entries[i], depth=(z+offset)%span-span+14;
          matrix.makeScale(scale,scale,scale).setPosition(x,y,depth);
          trees.setMatrixAt(i,matrix);
          matrix.setPosition(x,0,depth); shadows.setMatrixAt(j++,matrix);
        }
        trees.instanceMatrix.needsUpdate=true;
      }
      shadows.instanceMatrix.needsUpdate=true;
    }
    scroll(0);
    return {tree,soft,scroll,backdrop};
  }
  return {build};
})();
