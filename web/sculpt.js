// Abominable Shredz • character sculpting. Bodies are blended from soft shapes into one continuous skin, shaded in the
// creases and bound to the rig, so joints bend like cloth and muscle instead of showing separate balls and tubes.
window.Sculpt = (() => {
  'use strict';
  const V = (x,y,z) => new THREE.Vector3(x,y,z);
  const clamp = (v,a,b) => v < a ? a : v > b ? b : v;
  const step = (a,b,x) => { const t = clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };

  // Mesh size for every sculpt. Shading is worked out from the shapes, not the mesh, so a coarser one still looks smooth.
  // Triangles fall with its square and build time with its cube: keep phones in mind before lowering it.
  const DETAIL = 1.42;

  /* ---------- shapes: signed distance, a bounding box, a blend radius k and the bone each one follows ---------- */
  function placed(c,rot) {
    if(!rot) return (x,y,z,o) => { o[0]=x-c[0]; o[1]=y-c[1]; o[2]=z-c[2]; };
    const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).elements;
    return (x,y,z,o) => { x-=c[0]; y-=c[1]; z-=c[2]; o[0]=e[0]*x+e[1]*y+e[2]*z; o[1]=e[4]*x+e[5]*y+e[6]*z; o[2]=e[8]*x+e[9]*y+e[10]*z; };
  }
  const o = [0,0,0];
  function ell(c,r,k=.03,bone=0,rot) {
    const at = placed(c,rot), [a,b,d] = r, R = Math.max(a,b,d), m = Math.min(a,b,d);
    return {k,bone,lo:c.map(v => v-R),hi:c.map(v => v+R),f(x,y,z) {
      at(x,y,z,o); const X=o[0]/a, Y=o[1]/b, Z=o[2]/d, p=Math.sqrt(X*X+Y*Y+Z*Z); if(p < 1e-6) return -m;
      const U=X/a, W=Y/b, Q=Z/d; return p*(p-1)/Math.sqrt(U*U+W*W+Q*Q); }};
  }
  function cap(a,b,ra,rb=ra,k=.03,bone=0) {
    const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2], L=dx*dx+dy*dy+dz*dz || 1e-9, R=Math.max(ra,rb);
    return {k,bone,lo:a.map((v,i) => Math.min(v,b[i])-R),hi:a.map((v,i) => Math.max(v,b[i])+R),f(x,y,z) {
      x-=a[0]; y-=a[1]; z-=a[2]; const t=clamp((x*dx+y*dy+z*dz)/L,0,1); x-=dx*t; y-=dy*t; z-=dz*t;
      return Math.sqrt(x*x+y*y+z*z)-ra-(rb-ra)*t; }};
  }
  function box(c,h,round=.01,k=.02,bone=0,rot) {
    const at = placed(c,rot), R = Math.hypot(...h);
    return {k,bone,lo:c.map(v => v-R),hi:c.map(v => v+R),f(x,y,z) {
      at(x,y,z,o); const X=Math.abs(o[0])-h[0]+round, Y=Math.abs(o[1])-h[1]+round, Z=Math.abs(o[2])-h[2]+round;
      return Math.hypot(Math.max(X,0),Math.max(Y,0),Math.max(Z,0))+Math.min(Math.max(X,Y,Z),0)-round; }};
  }
  // Takes a shape out of what came before it, or keeps only the part inside it.
  const cut = (s,k=.01) => ({...s,k,op:1}), keep = (s,k=.01) => ({...s,k,op:2});
  const above = y => ({bone:0,f:(x,Y) => y-Y}), below = y => ({bone:0,f:(x,Y) => Y-y});

  function field(shapes,fold) {
    return (x,y,z) => {
      let d = 1e9;
      for(let i=0;i<shapes.length;i++) {
        const s = shapes[i], k = s.k;
        // Skip shapes that are too far away to change the answer.
        if(!s.op) { const L=s.lo, H=s.hi, far=d+k; if(L[0]-x > far || x-H[0] > far || L[1]-y > far || y-H[1] > far || L[2]-z > far || z-H[2] > far) continue; }
        let e = s.f(x,y,z);
        if(s.op) { if(s.op === 1) e = -e; const h = Math.max(k-Math.abs(d-e),0)/k; d = Math.max(d,e)+h*h*k*.25; }
        else { const h = Math.max(k-Math.abs(d-e),0)/k; d = Math.min(d,e)-h*h*k*.25; }
      }
      return fold ? d+fold(x,y,z) : d;
    };
  }
  function slope(f,p,e,out) {
    const [x,y,z] = p; out[0]=f(x+e,y,z)-f(x-e,y,z); out[1]=f(x,y+e,z)-f(x,y-e,z); out[2]=f(x,y,z+e)-f(x,y,z-e);
    const l = Math.hypot(...out) || 1e-9; for(let i=0;i<3;i++) out[i]/=l; return l/(2*e);
  }
  function settle(f,p,lift=0,times=2) {
    const n=[0,0,0]; for(let i=0;i<times;i++) { const g=Math.max(.35,slope(f,p,.003,n)), d=(f(...p)-lift)/g; for(let j=0;j<3;j++) p[j]-=n[j]*d; }
    return n;
  }
  // Up to four bones per point, by how near each bone's own shapes are.
  function binder(shapes,bones,soft) {
    const list = Array.from({length:bones},(_,b) => shapes.filter(s => s.bone === b && !s.op));
    return p => {
      const d = list.map(q => q.reduce((m,s) => Math.min(m,s.f(...p)),1e9)), near = Math.min(...d);
      const w = d.map((v,i) => [i,Math.exp(-(v-near)/soft)]).sort((a,b) => b[1]-a[1]).slice(0,4);
      while(w.length < 4) w.push([0,0]);
      const sum = w.reduce((t,q) => t+q[1],0); return [w.map(q => q[0]),w.map(q => q[1]/sum)];
    };
  }
  function geometry(pos,nor,col,idx,bind) {
    const g = new THREE.BufferGeometry(), put = (n,a,s) => g.setAttribute(n,new THREE.Float32BufferAttribute(a,s));
    put('position',pos,3); put('normal',nor,3); put('color',col,3); g.setIndex(idx);
    if(bind) {
      const si=[], sw=[]; for(let i=0;i<pos.length;i+=3) { const [a,b]=bind([pos[i],pos[i+1],pos[i+2]]); si.push(...a); sw.push(...b); }
      g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(si,4)); put('skinWeight',sw,4);
    }
    g.computeBoundingSphere(); return g;
  }
  // Turns a sculpt into a smooth mesh (surface nets), then darkens creases and undersides.
  // paint(x,y,z,nx,ny,nz) may return a brightness or an [r,g,b] multiplier.
  function mesh(shapes,{cell=.012,fold,paint,ao=1,reach=.05,bones=0,soft=.022,bind=shapes}={}) {
    cell *= DETAIL;
    const f = field(shapes,fold), solid = shapes.filter(s => !s.op), pad = cell*2.5;
    const lo=[0,1,2].map(i => Math.min(...solid.map(s => s.lo[i]))-pad), hi=[0,1,2].map(i => Math.max(...solid.map(s => s.hi[i]))+pad);
    const [nx,ny,nz]=[0,1,2].map(i => Math.ceil((hi[i]-lo[i])/cell)+1), grid=new Float32Array(nx*ny*nz), sy=nx, sz=nx*ny;
    for(let k=0;k<nz;k++) for(let j=0;j<ny;j++) for(let i=0;i<nx;) {
      const d=f(lo[0]+i*cell,lo[1]+j*cell,lo[2]+k*cell), run=Math.max(1,Math.floor(Math.abs(d)*.55/cell)), at=i+j*sy+k*sz;
      for(let q=0;q<run && i<nx;q++,i++) grid[at+q]=d;   // far from the surface, skip ahead
    }
    const pos=[], idx=[], slot=new Int32Array(nx*ny*nz).fill(-1);
    for(let k=0;k<nz-1;k++) for(let j=0;j<ny-1;j++) for(let i=0;i<nx-1;i++) {
      const a=i+j*sy+k*sz; let mask=0, n=0, X=0, Y=0, Z=0;
      for(let c=0;c<8;c++) if(grid[a+(c&1)+(c>>1&1)*sy+(c>>2)*sz] < 0) mask|=1<<c;
      if(!mask || mask === 255) continue;
      for(let c=0;c<8;c++) for(let e=1;e<8;e<<=1) if(!(c&e) && (mask>>c&1) !== (mask>>(c|e)&1)) {
        const u=grid[a+(c&1)+(c>>1&1)*sy+(c>>2)*sz], q=c|e, v=grid[a+(q&1)+(q>>1&1)*sy+(q>>2)*sz], t=clamp(u/(u-v),0,1);
        X+=(c&1)+(e === 1 ? t : 0); Y+=(c>>1&1)+(e === 2 ? t : 0); Z+=(c>>2)+(e === 4 ? t : 0); n++;
      }
      slot[a]=pos.length/3; pos.push(lo[0]+(i+X/n)*cell,lo[1]+(j+Y/n)*cell,lo[2]+(k+Z/n)*cell);
    }
    const face=(a,b,c,d,flip) => { if(a<0||b<0||c<0||d<0) return; flip ? idx.push(a,c,b,a,d,c) : idx.push(a,b,c,a,c,d); };
    for(let k=1;k<nz-1;k++) for(let j=1;j<ny-1;j++) for(let i=1;i<nx-1;i++) {
      const a=i+j*sy+k*sz, s=grid[a] < 0;
      if(s !== grid[a+1] < 0) face(slot[a-sy-sz],slot[a-sz],slot[a],slot[a-sy],!s);
      if(s !== grid[a+sy] < 0) face(slot[a-1-sz],slot[a-1],slot[a],slot[a-sz],!s);
      if(s !== grid[a+sz] < 0) face(slot[a-1-sy],slot[a-sy],slot[a],slot[a-1],!s);
    }
    const nor=[], col=[];
    for(let i=0;i<pos.length;i+=3) {
      const p=[pos[i],pos[i+1],pos[i+2]], start=[...p]; settle(f,p);
      if(Math.hypot(p[0]-start[0],p[1]-start[1],p[2]-start[2]) > cell) for(let q=0;q<3;q++) p[q]=start[q];
      const n=[0,0,0]; slope(f,p,cell*.45,n);
      pos[i]=p[0]; pos[i+1]=p[1]; pos[i+2]=p[2]; nor.push(...n);
      let open=0; for(const h of [.35,1]) open+=clamp(f(p[0]+n[0]*reach*h,p[1]+n[1]*reach*h,p[2]+n[2]*reach*h)/(reach*h),0,1)*.5;
      const v=1-ao*(1-open)*.85, t=paint ? paint(...p,...n) : 1, c=t.length ? t : [t,t,t];
      col.push(v*v*c[0],v*(.25+.75*v)*c[1],Math.pow(v,1.25)*c[2]);   // creases go cool, like the shade on snow
    }
    return geometry(pos,nor,col,idx,bones ? binder(bind,bones,soft) : null);
  }
  // A layer lying `proud` over another sculpt, inside one box: a patch pocket or its flap.
  function patch(shapes,fold,proud,c,h,round,rot,bone=0) {
    const f=field(shapes,fold), R=Math.hypot(...h);
    return [{k:.001,bone,lo:c.map(v => v-R),hi:c.map(v => v+R),f:(x,y,z) => { const d=f(x,y,z); return Math.max(d-proud,-.009-d); }},keep(box(c,h,round,.01,bone,rot),.006)];
  }
  // A band lying on a sculpt: zips, seams, straps and stripes. path is a list of points near the surface.
  function band(shapes,path,half,{lift=.003,fold,bones=0,soft=.022,close=false,steps=0,across=4,thick=0,shade=1}={}) {
    const f=field(shapes,fold), curve=new THREE.CatmullRomCurve3(path.map(p => V(...p)),close), n=steps || path.length*6;
    const pos=[], nor=[], col=[], idx=[], spine=[];
    for(let i=0;i<=n;i++) { const p=curve.getPoint(i/n).toArray(), m=settle(f,p,lift,4); spine.push({p,m:[...m]}); }
    for(let i=0;i<=n;i++) {
      const a=spine[close ? (i-1+n)%n : Math.max(0,i-1)].p, b=spine[close ? (i+1)%n : Math.min(n,i+1)].p, {p,m}=spine[i];
      const side=V(b[0]-a[0],b[1]-a[1],b[2]-a[2]).cross(V(...m)).normalize(), wide=typeof half === 'function' ? half(i/n) : half;
      for(let j=0;j<=across;j++) {
        const u=j/across*2-1, q=[p[0]+side.x*u*wide,p[1]+side.y*u*wide,p[2]+side.z*u*wide], edge=1-u*u;
        settle(f,q,lift+thick*Math.sqrt(Math.max(0,edge))-(Math.abs(u) === 1 ? lift*1.6 : 0),2); const k=[0,0,0]; slope(f,q,.006,k);
        const tip=thick ? u*.7 : 0; pos.push(...q); nor.push(...V(k[0]+side.x*tip,k[1]+side.y*tip,k[2]+side.z*tip).normalize().toArray());
        const s=shade*(.86+.14*edge); col.push(s,s,s);
        if(i && j) { const w=across+1, c=i*w+j; idx.push(c-w-1,c,c-1, c-w-1,c-w,c); }
      }
    }
    return geometry(pos,nor,col,idx,bones ? binder(shapes,bones,soft) : null);
  }
  // Skins a mesh to ordinary groups in their current pose. The poses then move it with no extra work.
  function skin(geo,material,parent,bones) {
    const m=new THREE.SkinnedMesh(geo,material); m.frustumCulled=false; parent.add(m);
    let top=parent; while(top.parent) top=top.parent; top.updateMatrixWorld(true);
    const home=new THREE.Matrix4().copy(parent.matrixWorld);
    m.bind(new THREE.Skeleton(bones,bones.map(b => new THREE.Matrix4().copy(b.matrixWorld).invert().multiply(home))),new THREE.Matrix4());
    return m;
  }

  /* ---------- the rider ---------- */
  // Rest pose, in the upper body's own space: shoulders, elbows and wrists. Bones: 0 torso, 1-2 left arm, 3-4 right arm.
  const arm = (s,x,y) => { const a=[s*x,y,0], e=[a[0]+s*.157,y-.114,.044]; return {a,e,w:[e[0]+s*.159,e[1]+.014,e[2]+.069],up:s<0 ? 1 : 3,low:s<0 ? 2 : 4}; };
  const lerp3 = (a,b,t) => a.map((v,i) => v+(b[i]-v)*t);
  // A riding jacket drops lower at the back than the front.
  const hem = z => -.026+.2*clamp(z,-.13,.13);
  function jacket(hood=true,open=false) {
    const S=[ell([0,.325,-.004],[.188,.133,.123],.05),ell([0,.17,.002],[.152,.172,.12],.06),ell([0,.045,0],[.156,.08,.124],.05),
      cap([-.15,.378,-.012],[.15,.378,-.012],.062,.062,.05),ell([0,.448,-.02],[.105,.05,.095],.05)];
    const arms=[-1,1].map(s => arm(s,.188,.361));
    for(const q of arms) S.push(cap(q.a,q.e,.07,.057,.045,q.up),cap(q.e,q.w,.058,.046,.02,q.low),ell(lerp3(q.e,q.w,.92),[.04,.052,.052],.025,q.low));
    if(hood) S.push(ell([0,.418,-.105],[.142,.062,.075],.035,0,[.35,0,0]),cut(ell([0,.47,-.09],[.085,.05,.05]),.03));   // the hood, folded down
    if(open) S.push(ell([0,.02,-.01],[.163,.09,.128],.05),ell([0,.15,0],[.178,.17,.128],.05)); else if(hood) S.push(ell([0,.0,-.024],[.163,.088,.124],.05),keep({bone:0,f:(x,y,z) => hem(z)-y},.018)); else S.push(keep(above(.006),.018));
    // Cloth gathers at the elbows and the waist, and nowhere else.
    const fold=(x,y,z) => {
      const waist=step(.02,.06,y)*step(.24,.12,y)*.0042*Math.sin(y*88+1.6*Math.sin(x*17)+(z>0 ? 0 : 1.4)), s=x<0 ? -1 : 1, q=arms[s<0 ? 0 : 1];
      const d=Math.hypot(x-q.e[0],y-q.e[1],z-q.e[2]), sleeve=step(.13,.05,d)*step(.2,.27,Math.abs(x))*.0058*Math.sin((x*s-.3)*112+z*30);
      // Insulated panels: soft horizontal pillows between stitch lines, front and back, easing off toward the shoulders.
      const pad=.0046*Math.sqrt(Math.abs(Math.sin(y*31+.5)))*step(.4,.33,y)+.0036*Math.sqrt(Math.abs(Math.sin(Math.abs(x)*30)))*step(.2,.25,Math.abs(x));
      return waist*.7+sleeve-pad;
    };
    return {S,fold};
  }
  // The modern outfits: a boxy hoodie, gathered at a ribbed hem, or a straight, longer shell. Same skeleton, roomier cloth.
  function boxy(hoodie) {
    const S=[ell([0,.325,-.002],[.206,.138,.14],.05),box([0,.18,0],[.19,.19,.138],.1,.06),cap([-.155,.374,-.01],[.155,.374,-.01],.072,.072,.05)];
    const arms=[-1,1].map(s => arm(s,.188,.361));
    for(const q of arms) S.push(cap(q.a,q.e,.088,.077,.04,q.up),cap(q.e,q.w,.078,.066,.025,q.low),ell(lerp3(q.e,q.w,.72),[.05,.074,.074],.03,q.low));
    S.push(ell([0,.43,-.095],[.165,.078,.095],.035,0,[.35,0,0]),ell([0,.448,.0],[.146,.062,.135],.04),cut(ell([0,.52,.02],[.112,.09,.112]),.025));
    // A few big folds: pulled across the elbows and sagging over the waist.
    const fold=(x,y,z) => {
      const s=x<0 ? -1 : 1, q=arms[s<0 ? 0 : 1], d=Math.hypot(x-q.e[0],y-q.e[1],z-q.e[2]), sleeve=step(.15,.05,d)*step(.21,.28,Math.abs(x));
      const waist=step(-.03,.03,y)*step(.2,.07,y)*step(.24,.18,Math.abs(x));
      return .0085*sleeve*Math.sin((x*s-.3)*74+z*26)+.0062*waist*Math.sin(y*58+x*15*s+(z>0 ? 0 : 1.7));
    };
    return {S,fold};
  }
  // The park hoodie: an easy, straight body that blouses over a narrow rib, slim sleeves and a real hood folded down behind.
  function hoodie() {
    const S=[ell([0,.32,-.002],[.186,.132,.126],.045),box([0,.17,0],[.172,.18,.126],.095,.05),cap([-.142,.37,-.01],[.142,.37,-.01],.064,.064,.045)];
    const arms=[-1,1].map(s => arm(s,.188,.361));
    for(const q of arms) S.push(cap(q.a,q.e,.073,.062,.035,q.up),cap(q.e,q.w,.063,.052,.02,q.low),ell(lerp3(q.e,q.w,.62),[.045,.061,.061],.03,q.low));
    // The hood: a slumped bag behind the neck whose rim runs forward over the shoulders and meets at the throat.
    S.push(ell([0,.424,-.138],[.112,.09,.058],.035,0,[.4,0,0]),cap([-.05,.492,-.138],[.05,.492,-.138],.026,.026,.03));
    for(const s of [-1,1]) S.push(cap([s*.05,.492,-.138],[s*.108,.47,-.05],.026,.025,.022),cap([s*.112,.468,-.05],[s*.09,.43,.05],.026,.024,.016),cap([s*.09,.43,.05],[s*.028,.385,.112],.024,.019,.016));
    for(const s of [-1,1]) S.push(cap([s*.108,.435,-.085],[s*.1,.425,.0],.034,.03,.025));   // closes the hood onto the shoulder
    S.push(cut(ell([0,.515,-.066],[.078,.066,.058]),.018),cut(cap([0,.45,.01],[0,.6,.02],.083,.1),.015));
    const fold=(x,y,z) => {
      const s=x<0 ? -1 : 1, q=arms[s<0 ? 0 : 1], d=Math.hypot(x-q.e[0],y-q.e[1],z-q.e[2]), out=Math.abs(x);
      const elbow=step(.13,.04,d)*step(.21,.28,out), stack=step(.38,.44,out)*step(.485,.465,out), waist=step(-.03,.02,y)*step(.17,.05,y)*step(.24,.18,out);
      const drag=step(.12,.2,y)*step(.36,.27,y)*step(.05,.13,out)*step(.22,.17,out);   // pulled from the armpit across the chest
      return .0062*elbow*Math.sin((x*s-.3)*88+z*30)+.0042*stack*Math.sin(out*190+z*14)+.0068*waist*Math.sin(y*66+x*13*s+(z>0 ? 0 : 1.7))+.0036*drag*Math.sin((y-out*.8)*70+z*9);
    };
    return {S,fold};
  }
  // Lets a jacket hang over the hips. legs gives each hip and knee in the torso's space; the cloth runs on over the top of
  // both thighs, follows them (bones 5 and 6) and ends in one hem that crosses each thigh squarely, `long` metres
  // below the hip, and hangs no lower than `drop` behind, so the seat stays flat. `wide` is half its width there.
  function drape(torso,legs,across,long,drop,wide,rib) {
    const L=legs.map(({h,k}) => { const d=V(k[0]-h[0],k[1]-h[1],k[2]-h[2]).normalize().toArray(); return {h,d,w:-(d[0]*h[0]+d[1]*h[1]+d[2]*h[2])-long}; }), [A,B]=L;
    const past=(x,y,z) => { const t=step(-.07,.07,across[0]*x+across[1]*y+across[2]*z+across[3]);   // how far past the hem a point is
      return Math.max(-drop-y,(A.d[0]*x+A.d[1]*y+A.d[2]*z+A.w)*(1-t)+(B.d[0]*x+B.d[1]*y+B.d[2]*z+B.w)*t); };
    const S=[...torso.S,box([0,.0,.002],[wide,.14,.13],.085,.04)];
    L.forEach(({h,d},i) => S.push(cap(h,h.map((v,j) => v+d[j]*(long+.12)),wide*.536,wide*.571,.035,5+i)));
    S.push(keep({bone:0,f:(x,y,z) => past(x,y,z)-Math.max(0,y-.03)*4},.012));
    const base=torso.fold, fold=(x,y,z) => {
      const p=y < .12 ? past(x,y,z) : -1, low=step(.12,.03,y);
      return base(x,y,z)*(1-low)+(rib ? .016*step(-.044,-.03,p)*low : 0);
    };
    return {S,fold,hem:{a:[...A.d,A.w],b:[...B.d,B.w],across,drop}};
  }
  // Bare muscle for the Jacked Pack, over the same skeleton with wider shoulders.
  function muscle() {
    const S=[ell([0,.3,-.01],[.2,.15,.125],.05),ell([0,.13,0],[.15,.15,.112],.05),ell([0,.03,0],[.152,.07,.115],.05),cap([0,.4,-.02],[0,.5,.005],.083,.07,.05)];
    for(const s of [-1,1]) {
      S.push(ell([s*.088,.33,.088],[.104,.074,.052],.024,0,[-.1,s*.24,s*.14]));                     // chest
      S.push(ell([s*.178,.255,-.045],[.075,.135,.085],.035,0,[0,0,-s*.3]));                         // lats
      S.push(cap([s*.05,.458,-.03],[s*.19,.4,-.025],.06,.052,.04));                                 // traps
      S.push(ell([s*.092,.352,-.098],[.088,.075,.05],.025,0,[0,0,s*.35]),cap([s*.045,.06,-.09],[s*.05,.24,-.1],.034,.036,.022));   // back
      for(let i=0;i<4;i++) S.push(ell([s*.038,.06+i*.053,.089+[0,.004,.006,.003][i]],[.039,.029,.028],.02));                        // abs
      S.push(ell([s*.112,.12,.052],[.042,.09,.05],.04,0,[0,0,s*.16]));                             // obliques
      const q=arm(s,.232,.375), M=lerp3(q.a,q.e,.55), F=lerp3(q.e,q.w,.3);
      S.push(ell(q.a,[.098,.1,.102],.028,q.up),cap(q.a,q.e,.068,.058,.03,q.up));
      S.push(ell([M[0],M[1]+.012,M[2]+.042],[.075,.05,.05],.02,q.up,[0,-s*.25,-s*.62]),ell([M[0]-s*.01,M[1]-.02,M[2]-.036],[.08,.052,.048],.02,q.up,[0,-s*.2,-s*.62]));
      S.push(cap(q.e,q.w,.058,.042,.03,q.low),ell([F[0],F[1]+.008,F[2]],[.07,.056,.056],.025,q.low,[0,-s*.4,0]));
    }
    S.push(cut(cap([0,.285,.17],[0,.375,.158],.009),.022),cut(cap([0,.1,-.142],[0,.4,-.158],.012),.03),cut(ell([0,.092,.13],[.007,.01,.02]),.01));
    return {S,fold:null};
  }
  return {V,clamp,step,ell,cap,box,cut,keep,above,below,field,mesh,patch,band,skin,settle,arm,lerp3,hem,jacket,boxy,hoodie,drape,muscle};
})();
