# Builds the other outfits from blender/Glacier-Park.blend and saves them, one collection each, in blender/Glacier-Skins.blend.
#   /Applications/Blender.app/Contents/MacOS/Blender --background --disable-autoexec --python blender/skins.py
# Garments start as copies of the hoodie, sleeves and pants, so they keep its fit and bone weights. Hard and round parts are
# sculpted from blended shapes, the way web/sculpt.js does it. The original file is only read.
import bpy, bmesh, math, os
import numpy as np
import openvdb
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

HERE = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.open_mainfile(filepath=os.path.join(HERE,'Glacier-Park.blend'))
RIG = bpy.data.objects['Rider Rig']
MAT = {k:next(m for m in bpy.data.materials if m.name.startswith(p)) for k,p in {'jacket':'01','grey':'02','panel':'03','knit':'04','pants':'05','patch':'06','black':'07','stitch':'08','thread':'09','dark':'10','metal':'11','rubber':'12','lining':'13'}.items()}
def paint(name, rgb, rough=.6, metal=0, coat=0):
    m = bpy.data.materials.new(name); b = m.node_tree.nodes['Principled BSDF'] if m.node_tree else None
    if b is None: m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb,1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Coat Weight'].default_value = coat
    MAT[name] = m; return m
paint('helmet',(.122,.133,.159),.34,0,.35)

step = lambda a,b,x: (lambda t: t*t*(3-2*t))(np.clip((np.asarray(x,float)-a)/(b-a),0,1))
mix = lambda a,b,t: a+(b-a)*t

# ---------- meshes ----------
def collection(name):
    c = bpy.data.collections.new(name); bpy.context.scene.collection.children.link(c); return c
def rigged(o, coll):
    coll.objects.link(o); o.parent = RIG; m = o.modifiers.new('Armature','ARMATURE'); m.object = RIG; return o
def make(name, verts, faces, mat, coll, weights):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float,v)) for v in verts],[],[tuple(map(int,f)) for f in faces]); me.materials.append(MAT[mat]); me.shade_smooth()
    o = bpy.data.objects.new(name,me); rigged(o,coll); wear(o,weights); return o
# weights: a bone name, or a garment to copy the nearest weights from.
def wear(o, weights):
    o.vertex_groups.clear()
    if isinstance(weights,str): o.vertex_groups.new(name=weights).add(range(len(o.data.vertices)),1,'REPLACE'); return
    src = weights.data; tree = KDTree(len(src.vertices)); names = [g.name for g in weights.vertex_groups]
    for i,v in enumerate(src.vertices): tree.insert(v.co,i)
    tree.balance(); groups = {n:o.vertex_groups.new(name=n) for n in names}
    for v in o.data.vertices:
        for g in src.vertices[tree.find(v.co)[1]].groups: groups[names[g.group]].add([v.index],g.weight,'REPLACE')
places = lambda o: np.array([v.co for v in o.data.vertices])
normals = lambda o: np.array([v.normal for v in o.data.vertices])
def move(o, P): o.data.vertices.foreach_set('co',np.asarray(P,'f').ravel()); o.data.update()
# A copy of one of the model's garments with its folds relaxed by `calm` (0 keeps them all).
def garment(source, name, coll, calm=.6, passes=14, detail=True):
    s = bpy.data.objects[source]; me = s.data.copy(); o = bpy.data.objects.new(name,me)
    for g in s.vertex_groups: o.vertex_groups.new(name=g.name)
    rigged(o,coll); me.shade_smooth()
    P = places(o); n = len(P); E = np.array([e.vertices for e in me.edges]); deg = np.bincount(E.ravel(),minlength=n)[:,None]; Q = P.copy()
    edge = np.zeros(n,bool)   # hold open ends still
    for f in me.polygons:
        if len(f.vertices) > 4: edge[list(f.vertices)] = True
    for _ in range(passes):
        S = np.zeros_like(Q); np.add.at(S,E[:,0],Q[E[:,1]]); np.add.at(S,E[:,1],Q[E[:,0]]); S /= deg; S[edge] = Q[edge]; Q = mix(Q,S,.6)
    move(o,mix(P,Q,calm)); return o
def drop(o, bad):   # removes faces whose middle fails the test
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm,geom=[f for f in bm.faces if bad(f.calc_center_median())],context='FACES'); bm.to_mesh(o.data); bm.free()
def refine(o):   # bakes in one level of smoothing so panels can be cut cleanly
    bpy.context.view_layer.objects.active = o; m = o.modifiers.new('s','SUBSURF'); m.levels = 1
    with bpy.context.temp_override(object=o,active_object=o,selected_objects=[o]):
        while o.modifiers[0] != m: bpy.ops.object.modifier_move_up(modifier='s')
        bpy.ops.object.modifier_apply(modifier='s')
def panels(o, cuts, choose, mats):   # cuts the cloth along planes, then dresses each side
    o.data.materials.clear()
    for m in mats: o.data.materials.append(MAT[m])
    bm = bmesh.new(); bm.from_mesh(o.data)
    for co,no in cuts: bmesh.ops.bisect_plane(bm,geom=[*bm.verts,*bm.edges,*bm.faces],dist=1e-5,plane_co=co,plane_no=no)
    for f in bm.faces: f.material_index = choose(f.calc_center_median()); f.smooth = True
    bm.to_mesh(o.data); bm.free()
class Cloth:   # finds the surface of a garment
    def __init__(self, o): self.o = o; bm = bmesh.new(); bm.from_mesh(o.data); self.t = BVHTree.FromBMesh(bm); bm.free()
    def ray(self, a, d):
        p,n,_,_ = self.t.ray_cast(Vector(a),Vector(d)); 
        return (p,-n if n.dot(Vector(d)) > 0 else n) if p else None
    def flat(self, x, z, s):   # a buckle may overhang the hem, so carry on from the nearest cloth
        for d in (0,.01,-.01,.02,-.02,.03,-.03,.045,-.045):
            h = self.ray((x,-s,z+d),(0,s,0))
            if h: return (h[0]-Vector((0,0,d)),h[1])
    def front(self, x, z): return self.flat(x,z,1)
    def back(self, x, z): return self.flat(x,z,-1)
    def side(self, s, y, z): return self.ray((s,y,z),(-s,0,0))
    def ring(self, c, a, z, tilt=0): d = Vector((math.sin(a),-math.cos(a),0)); return self.ray(Vector((c[0],c[1],z+tilt*math.cos(a)))+d,-d)
def curve(pts, n):   # an even Catmull-Rom run through the points
    P = np.array(pts,float); P = np.vstack([2*P[0]-P[1],P,2*P[-1]-P[-2]]); out = []
    for i in range(1,len(P)-2):
        a,b,c,d = P[i-1:i+3]
        for t in np.linspace(0,1,12,endpoint=False): out.append(.5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3))
    out.append(P[-2]); out = np.array(out); L = np.r_[0,np.cumsum(np.linalg.norm(np.diff(out,axis=0),axis=1))]; s = np.linspace(0,L[-1],n)
    return np.stack([np.interp(s,L,out[:,k]) for k in range(out.shape[1])],1)
# A strip along surface hits: half wide, high proud, sunk a little so its edges vanish into the cloth. Round ones are cords and seams.
def strip(name, hits, half, high, mat, coll, weights, close=False, sink=.0015, sides=8, square=.55, lift=0):
    hits = [h for h in hits if h]; n = len(hits); P = np.array([h[0] for h in hits]); N = np.array([h[1] for h in hits]); V = []; F = []
    if n < 2: raise ValueError(name)
    for _ in range(3):
        M = N.copy(); a = np.roll(N,1,0); b = np.roll(N,-1,0)
        if not close: a[0] = N[0]; b[-1] = N[-1]
        N = M*.5+(a+b)*.25; N /= np.linalg.norm(N,axis=1,keepdims=True)
    T = np.roll(P,-1,0)-np.roll(P,1,0)
    if not close: T[0] = P[1]-P[0]; T[-1] = P[-1]-P[-2]
    S = np.cross(T,N); S /= np.linalg.norm(S,axis=1,keepdims=True); W = half if callable(half) else (lambda t: half)
    for i in range(n):
        for j in range(sides):
            a = (j+.5)*math.tau/sides; c,s = math.cos(a),math.sin(a); c = math.copysign(abs(c)**square,c); s = math.copysign(abs(s)**square,s)
            V.append(P[i]+S[i]*c*W(i/(n-1))+N[i]*(lift+(high-sink)/2+s*(high+sink)/2))
        if i or close:
            p = (i-1)%n
            for j in range(sides): k = (j+1)%sides; F.append((p*sides+j,i*sides+j,i*sides+k,p*sides+k))
    if not close: F += [tuple(range(sides)),tuple(range((n-1)*sides,n*sides))[::-1]]
    o = make(name,V,F,mat,coll,weights); fix(o); return o
def fix(o):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free(); return o
def seam(name, hits, coll, weights, mat='stitch', r=.0026, close=False): return strip(name,hits,r,r*.9,mat,coll,weights,close,r*.8,6,1)
# A soft-edged pad lying on the cloth over a rounded outline: flaps, patches, badges.
def pad(name, hit, w, h, high, mat, coll, weights, corner=.3, n=9, skew=0):
    V = []; F = []; V2 = {}
    for j in range(n+1):
        for i in range(n+1):
            u,v = i/n*2-1,j/n*2-1; e = 2/max(corner,.05); L = (abs(u)**e+abs(v)**e)**(1/e) or 1; m = max(abs(u),abs(v)); q = hit(u*m/L*w+skew*v*h,v*m/L*h)
            if not q: raise ValueError(name)
            rise = high*(1-max(abs(u),abs(v))**8)-.0015; V.append(np.array(q[0])+np.array(q[1])*rise)
            if i and j: k = j*(n+1)+i; F.append((k-n-2,k-n-1,k,k-1))
    o = make(name,V,F,mat,coll,weights); m = o.modifiers.new('Soft','SUBSURF'); m.levels = 0; m.render_levels = 1; return o

# ---------- sculpting ----------
def turn(c, rot, X):
    X = X-np.array(c,float)
    if rot is None: return X
    a,b,g = rot; rx = np.array([[1,0,0],[0,math.cos(a),-math.sin(a)],[0,math.sin(a),math.cos(a)]]); ry = np.array([[math.cos(b),0,math.sin(b)],[0,1,0],[-math.sin(b),0,math.cos(b)]]); rz = np.array([[math.cos(g),-math.sin(g),0],[math.sin(g),math.cos(g),0],[0,0,1]])
    return X@(rx@ry@rz)
def ell(c, r, k=.03, rot=None):
    r = np.array(r,float)
    def f(X): o = turn(c,rot,X); p = np.linalg.norm(o/r,axis=-1); return p*(p-1)/np.maximum(np.linalg.norm(o/r/r,axis=-1),1e-9)
    return ('add',k,f)
def cap(a, b, ra, rb=None, k=.03):
    a,b = np.array(a,float),np.array(b,float); rb = ra if rb is None else rb; d = b-a; L = d@d or 1e-9
    def f(X): o = X-a; t = np.clip(o@d/L,0,1); return np.linalg.norm(o-t[...,None]*d,axis=-1)-ra-(rb-ra)*t
    return ('add',k,f)
def box(c, h, round=.01, k=.02, rot=None):
    def f(X): q = np.abs(turn(c,rot,X))-np.array(h)+round; return np.linalg.norm(np.maximum(q,0),axis=-1)+np.minimum(q.max(-1),0)-round
    return ('add',k,f)
cut = lambda s,k=.01: ('cut',k,s[2]); keep = lambda s,k=.01: ('keep',k,s[2])
above = lambda y: ('',0,lambda X: y-X[...,1]); below = lambda y: ('',0,lambda X: X[...,1]-y)
def field(shapes, X):
    d = np.full(X.shape[:-1],1e3)
    for op,k,f in shapes:
        e = f(X); h = np.maximum(k-np.abs(d-(-e if op == 'cut' else e)),0)/k
        d = np.minimum(d,e)-h*h*k*.25 if op == 'add' else np.maximum(d,-e if op == 'cut' else e)+h*h*k*.25
    return d
# The head's own space, as in the game: x across, y up, z out of the face, from the middle of the head.
YAW = -.1
def head(P):
    P = np.asarray(P,float); x,y,z = P[...,0],P[...,1],P[...,2]; c,s = math.cos(YAW),math.sin(YAW)
    return np.stack([x*c-z*s,-.047-(z*c+x*s),1.681+y],-1)
def sculpt(name, shapes, lo, hi, mat, coll, bone='Head', cell=.0045, fold=None, into=head, smooth=2, choose=None, bind=None):
    n = [int((b-a)/cell)+1 for a,b in zip(lo,hi)]; G = np.stack(np.meshgrid(*[a+np.arange(k)*cell for a,k in zip(lo,n)],indexing='ij'),-1).astype('f'); d = field(shapes,G)
    if fold: d = d+fold(G)
    g = openvdb.FloatGrid(1.0); g.copyFromArray(np.clip(d/cell,-9,9).astype('f')); V,Q = g.convertToQuads(0.0); V = np.array(V)*cell+np.array(lo)
    E = np.vstack([Q[:,[0,1]],Q[:,[1,2]],Q[:,[2,3]],Q[:,[3,0]]]); deg = np.maximum(np.bincount(E.ravel(),minlength=len(V)),1)[:,None]
    for _ in range(smooth): S = np.zeros_like(V); np.add.at(S,E[:,0],V[E[:,1]]); np.add.at(S,E[:,1],V[E[:,0]]); V = mix(V,S/deg,.45)
    mats = mat if isinstance(mat,list) else [mat]; o = make(name,into(V),map(tuple,Q),mats[0],coll,'Spine' if bind else bone); fix(o)
    for m in mats[1:]: o.data.materials.append(MAT[m])
    if choose: 
        for f in o.data.polygons: f.material_index = choose(*V[list(f.vertices)].mean(0))
    if bind:   # each point follows the bones whose shapes are nearest
        o.vertex_groups.clear(); names = list(bind); D = np.stack([field(bind[b],V) for b in names],1); W = np.exp(-(D-D.min(1,keepdims=True))/.032); W[W < .05] = 0; W /= W.sum(1,keepdims=True)
        for k,b in enumerate(names):
            v = o.vertex_groups.new(name=b)
            for i in np.nonzero(W[:,k])[0]: v.add([int(i)],float(W[i,k]),'REPLACE')
    return o
flat = lambda P: P   # for shapes placed in the model's own space: x across, y back, z up

NECK = lambda a,z: np.array([math.sin(a)*(.172+.02*(1.6-z)),-.042-math.cos(a)*(.178+.03*(1.6-z)),z])
def hood_down(C, facing):
    # The storm hood folded behind, tucked into a stand collar.
    for src,name in (('04 / Hood outer','Storm hood'),('05 / Hood facing','Storm hood facing'),('Rolled hood lip','Storm hood lip'),('Hood twin needle','Hood stitch')):
        o = garment(src,name,C,0 if 'lip' in name or 'stitch' in name else .4,8); P = places(o); a = np.arctan2(P[:,0],-(P[:,1]+.042)); f = 1-step(-.11,.05,P[:,1])
        inner = np.stack([np.sin(a)*.12,-.03-np.cos(a)*.10,np.clip(P[:,2],1.43,1.47)],1); move(o,mix(P,inner,f[:,None]))
        if name == 'Storm hood': o.data.materials[0] = MAT['jacket']
        else: o.data.materials[0] = MAT['jacket' if 'lip' in name else 'stitch' if 'stitch' in name else facing]
def collar(C, T, flap=True):
    K = Cloth(T)
    V = []; Fc = []; n = 72; rows = [(0,.001),(.05,.006),(.14,.010),(.3,.011),(.5,.0115),(.7,.0115),(.88,.011),(.96,.008),(1,.002),(1,-.005),(.94,-.009),(.7,-.009),(.4,-.009)]
    for t,o in rows:   # it leaves the cloth at the neckline and stands up round the chin, lower in front
        for i in range(n):
            a = i*math.tau/n; f = math.cos(a); d = np.array([math.sin(a),-f,0]); root = K.ring((0,-.02),a,1.395-.055*f); root = np.array(root[0]) if root else NECK(a,1.4)
            top = NECK(a,1.585-.03*f); p = mix(root,top,t); bulge = math.sin(math.pi*min(1,t*1.15))*(.012+.022*max(0,f)); V.append(p+d*(o+bulge+.0022*math.sin(t*26)*(o > 0)))
    for j in range(len(rows)-1):
        for i in range(n): k = (i+1)%n; Fc.append((j*n+i,j*n+k,(j+1)*n+k,(j+1)*n+i))
    col = make('Stand collar',V,Fc,'jacket',C,'Spine'); fix(col); L = Cloth(col)
    up = np.linspace(1.35,1.552,22)
    if flap: strip('Collar flap',[L.front(.012,z) for z in up],.026,.0065,'jacket',C,'Spine')
    strip('Collar zip',[L.front(-.021,z) for z in up],.0075,.003,'black',C,'Spine'); strip('Collar teeth',[L.front(-.021,z) for z in up],.0027,.005,'metal',C,'Spine',square=.8)
    strip('Zip pull',[L.front(-.022,1.535-.012*i) for i in range(5)],.0045,.006,'metal',C,'Spine',lift=.004)
    seam('Collar seam',[K.ring((0,-.02),i*math.tau/90,1.392-.055*math.cos(i*math.tau/90)) for i in range(90)],C,T,close=True)

# ---------- mountain shell ----------
def shell():
    C = collection('Mountain shell'); T = garment('01 / Oversized hoodie','Shell body',C,.55,16); P = places(T); N = normals(T)
    # Straighter and longer than the hoodie: the body hangs from the chest to a dropped hem, longest behind.
    low = 1-step(.86,1.12,P[:,2]); P += N*.005*step(.9,1.0,P[:,2])[:,None]; P[:,0] *= 1+.10*low; P[:,1] = (P[:,1]-.02)*(1+.10*low)+.02; P[:,2] -= low*(.055+.05*step(-.1,.2,P[:,1])); move(T,P)
    refine(T); hem = lambda y: .825-.05*float(step(-.1,.2,y))
    # Color blocks: main color over the chest, a panel round the middle that climbs to the back, and a grey skirt.
    slant = .16; rise = Vector((0,-slant,1)).normalized()
    panels(T,[((0,0,1.235),rise),((0,0,1.035),rise)],lambda p: 0 if (p-Vector((0,0,1.235))).dot(rise) > 0 else 1 if (p-Vector((0,0,1.035))).dot(rise) > 0 else 2,['jacket','panel','grey'])
    K = Cloth(T); mid = (0,.01); around = lambda z,n=96: [K.ring(mid,i*math.tau/n,z+0) for i in range(n)]
    def level(z, n=110):   # a ring that follows the sloping panel edge
        out = []
        for i in range(n):
            a = i*math.tau/n; h = K.ring(mid,a,z)
            for _ in range(3): h = K.ring(mid,a,z+slant*h[0].y)
            out.append(h)
        return out
    for i,z in enumerate((1.235,1.035)): seam(f'Panel seam {i}',level(z),C,T,close=True)
    ring = [K.ring(mid,i*math.tau/110,hem(.2*-math.cos(i*math.tau/110))+.022) for i in range(110)]; seam('Hem stitch',ring,C,T,close=True)
    # Center front: a storm flap with the zip along its edge, up to the top of the collar.
    zs = np.linspace(.845,1.352,60); strip('Storm flap',[K.front(.012,z) for z in zs],.027,.0075,'jacket',C,T); F = Cloth(bpy.data.objects['Storm flap'])
    strip('Zip tape',[K.front(-.021,z) for z in zs],.008,.003,'black',C,T); strip('Zip teeth',[K.front(-.021,z) for z in zs],.0028,.0052,'metal',C,T,square=.8)
    seam('Flap stitch',[F.front(.032,z) or K.front(.032,z) for z in zs[1:-1]],C,T,r=.0018)
    for i,z in enumerate((.9,1.1,1.3)): pad(f'Flap snap {i}',lambda u,v,z=z: F.front(.012+u,z+v),.0085,.0085,.0045,'metal',C,T,1,6)
    # A chest pocket with a sealed zip, and a pull that hangs from it.
    cz = np.linspace(1.17,1.36,26); strip('Chest zip',[K.front(.118,z) for z in cz],.0085,.0035,'black',C,T); strip('Chest teeth',[K.front(.118,z) for z in cz],.0022,.0052,'dark',C,T,square=.8)
    strip('Chest pull',[K.front(.118+.004*i,1.352-.011*i) for i in range(5)],.0042,.006,'metal',C,T,lift=.003)
    pad('Chest label',lambda u,v: K.front(-.13+u,1.315+v),.036,.012,.0032,'black',C,T,.25)
    # Hand pockets: a slanted flap each side.
    for s in (-1,1):
        path = curve([(s*.118,1.045),(s*.142,.985),(s*.163,.92)],22); strip(f'Hand flap {s}',[K.front(x,z) for x,z in path],.019,.0075,'jacket' if s < 0 else 'jacket',C,T)
        H = Cloth(bpy.data.objects[f'Hand flap {s}']); seam(f'Hand stitch {s}',[H.front(x+s*.011,z) for x,z in path[1:-1]],C,T,r=.0016)
        strip(f'Hand zip {s}',[K.front(x-s*.0225,z-.003) for x,z in path],.005,.0028,'black',C,T)
    # Sleeves: calmer cloth, a panel forearm with a dark tape, and a tabbed storm cuff over the glove.
    for s,q in ((1,'L'),(-1,'R')):
        A = garment(f'Raglan sleeve.{q}',f'Shell sleeve.{q}',C,.5,14); P = places(A); r = 1-step(.93,1.02,P[:,2])
        c = np.array([s*.373,-.118 if s > 0 else -.09]); d = P[:,:2]-c; P[:,:2] += d*(.12*r)[:,None]; P[:,2] -= .018*r; move(A,P); refine(A)
        panels(A,[((0,0,1.09),(0,0,1))],lambda p: 0 if p.z > 1.09 else 1,['jacket','panel']); B = Cloth(A)
        def loop(z, tilt=0, n=60):
            m = [v.co for v in A.data.vertices if abs(v.co.z-z) < .02]; c = sum(m,Vector())/len(m); return [B.ring((c.x,c.y),i*math.tau/n,z,tilt) for i in range(n)]
        strip(f'Sleeve tape.{q}',loop(1.09),.011,.0035,'black',C,A,True); seam(f'Cuff stitch.{q}',loop(.952),C,A,close=True)
        cuff = loop(.975); k = [cuff[i] for i in (range(8,26) if s > 0 else range(34,52))]; strip(f'Cuff tab.{q}',k,.013,.0055,'black',C,A)
        seam(f'Shoulder stitch.{q}',loop(1.33),C,A,r=.002,close=True)
        if s > 0:
            face = lambda u,v: B.ray((1,-.02+u,1.27+v),(-1,0,0)); pad('Pass pocket',face,.037,.045,.006,'dark',C,A,.22); PP = Cloth(bpy.data.objects['Pass pocket'])
            strip('Pass zip',[PP.ray((1,-.02+u,1.298),(-1,0,0)) for u in np.linspace(-.026,.026,12)],.0035,.003,'metal',C,A)
    hood_down(C,'panel'); collar(C,T)
    return C

# ---------- helmet ----------
def helmet():
    C = collection('Helmet')
    dome = [ell([0,.052,-.016],[.176,.166,.186],.03),ell([0,-.008,-.052],[.168,.112,.140],.05),cap([-.08,.092,.148],[.08,.092,.148],.0135,.0135,.03),cut(ell([0,-.075,.125],[.152,.142,.16]),.02),keep(above(-.066),.018)]
    hollow = cut(ell([0,.03,-.014],[.160,.166,.168]),.004)
    skin = lambda x,z: [x,.052+.166*math.sqrt(max(0,1-(x/.176)**2-((z+.016)/.186)**2))-.013,z]
    slots = [(skin(x,z-l),skin(x*1.06,z+l),r) for x,z,l,r in ((0,.055,.032,.0125),(-.058,.04,.034,.0125),(.058,.04,.034,.0125),(-.108,.012,.028,.0115),(.108,.012,.028,.0115),(0,-.095,.03,.0115),(-.058,-.095,.03,.012),(.058,-.095,.03,.012))]
    vents = [cut(cap(a,b,r),.009) for a,b,r in slots]
    # A groove where the crown shell sits over the lower one, dropping toward the back.
    groove = lambda X: .0052*np.exp(-((X[...,1]-.128-.17*X[...,2])/.0042)**2)
    sculpt('Helmet shell',[*dome,hollow,*vents],[-.2,-.09,-.22],[.2,.235,.19],'helmet',C,cell=.003,fold=groove)
    sculpt('Helmet liner',[ell([0,.03,-.014],[.153,.150,.160],.03),cut(ell([0,-.07,.12],[.137,.13,.15]),.02),keep(above(-.05),.015)],[-.18,-.08,-.2],[.18,.2,.17],'black',C,cell=.006)
    H = Cloth(bpy.data.objects['Helmet shell']); w = lambda x,y,z: Vector(head([x,y,z])); o = w(0,.03,-.01)
    def out(a, y): d = w(math.sin(a),y,math.cos(a))-w(0,y,0); c = w(0,y,-.01); return H.ray(c+d,-d)
    # Ear pads: quilted cloth with a stitched edge.
    for s in (-1,1):
        quilt = lambda X: .0018*(np.abs(np.sin((X[...,1]+X[...,2])*85))+np.abs(np.sin((X[...,1]-X[...,2])*85))-1)
        sculpt(f'Ear pad {s}',[ell([s*.140,-.068,-.012],[.027,.068,.056],.02),cap([s*.128,-.1,.0],[s*.105,-.125,.05],.017,.011,.03)],[-.2,-.16,-.1],[.2,.02,.09],'dark',C,cell=.0042,fold=quilt)
    # Goggle strap over the shell, held by a clip at the back.
    ys = lambda a: .012+.012*math.cos(a); arc = np.linspace(.98,math.tau-.98,84); strip('Goggle strap',[out(a,ys(a)) for a in arc],.021,.0055,'dark',C,'Head',square=.4)
    for i,k in enumerate((-.012,.012)): strip(f'Strap stripe {i}',[out(a,ys(a)+k) for a in arc],.0022,.0068,'grey',C,'Head')
    for s in (-1,1): strip(f'Strap clip {s}',[out(s*1.25+j*.02,ys(1.25)+0) for j in range(-3,4)],.025,.0085,'black',C,'Head',square=.4)
    strip('Strap keeper',[out(math.pi+j*.02,ys(math.pi)) for j in range(-5,6)],.027,.0105,'black',C,'Head',square=.4)
    pad('Keeper snap',lambda u,v: H.ray(w(u,ys(math.pi)+v,-1),w(0,0,1)-w(0,0,0)),.009,.009,.014,'metal',C,'Head',1,6)
    # Soft edge trim, rivets, a brand plate and the chin strap.
    for s in (-1,1):
        for i,(a,y) in enumerate(((1.12,.07),(2.35,.045))): pad(f'Rivet {s} {i}',lambda u,v,a=a,y=y: out(s*a+u/.17,y+v),.006,.006,.0035,'metal',C,'Head',1,6)
        chin = curve([[s*.128,-.11,.02],[s*.112,-.145,.055],[s*.06,-.172,.09],[0,-.178,.1]],16); strip(f'Chin strap {s}',[(w(*p),Vector((0,-.5,-.85)).normalized()) for p in chin],.0085,.004,'black',C,'Head')
    pad('Brow plate',lambda u,v: H.ray(w(u,.125+v,1),w(0,0,-1)-w(0,0,0)),.022,.0075,.003,'metal',C,'Head',.4)
    return C

# ---------- pieces shared by the other jackets ----------
for n,c,r,m in (('light',(.80,.82,.84),.8,0),('shade',(.42,.43,.44),.8,0),('stripe',(.023,.020,.065),.7,0),('skin',(.80,.46,.26),.5,0),('lips',(.66,.30,.20),.45,0),('gold',(.89,.51,.06),.28,.85),('suede',(.43,.165,.047),.85,0),('hide',(.22,.075,.022),.7,0),('denim',(.053,.120,.325),.85,0),
    ('captain',(.275,.016,.037),.75,0),('navy',(.025,.024,.044),.7,0),('linen',(.91,.90,.86),.8,0),('hair',(.105,.036,.016),.55,0),('dark hair',(.042,.017,.010),.55,0),('spikes',(.195,.069,.025),.6,0),('felt',(.105,.040,.016),.8,0),('tricorn',(.016,.016,.030),.75,0),('bandana',(.58,.037,.024),.8,0),('red',(.58,.032,.024),.65,0),('pack',(.033,.040,.085),.65,0),('white',(.86,.88,.92),.6,0),('board',(.024,.026,.034),.4,0),('pom',(.93,.57,.064),.9,0),('tan',(.62,.33,.13),.8,0),('orange',(.80,.093,.023),.8,0),('lens',(.10,.125,.19),.08,.6),('eye',(.82,.76,.69),.15,0),('iris',(.07,.028,.012),.15,0),('gaiter',(.58,.037,.024),.8,0)): paint(n,c,r,m)
AXIS = (0,.01)
def body(C, name, calm=.5, slim=1, flare=0, drop=0, tail=0):
    T = garment('01 / Oversized hoodie',name,C,calm,14); P = places(T); low = 1-step(.86,1.12,P[:,2])
    k = slim*(1+flare*low); P[:,0] *= k; P[:,1] = (P[:,1]-.02)*k+.02; P[:,2] -= low*(drop+tail*step(-.1,.2,P[:,1])); move(T,P); refine(T); return T
def rows(o, n):   # the ring each point of a sleeve or leg belongs to, and that ring's middle
    P = places(o); k = len(P)//n; M = P[:k*n].reshape(k,n,3).mean(1); return P,np.repeat(M,n,0)
def sleeve(C, name, q, calm=.5, slim=1, cuts=(), mats=('jacket',), cuff=1, wide=.93):
    A = garment(f'Raglan sleeve.{q}',f'{name}.{q}',C,calm,14); P,M = rows(A,38); r = 1-step(wide,wide+.09,P[:,2]); k = slim*(1+(cuff-1)*r); f = step(1.42,1.30,P[:,2]); P[:,:2] = M[:,:2]+(P[:,:2]-M[:,:2])*mix(1,k,f)[:,None]; move(A,P); refine(A)
    if len(mats) == 1: A.data.materials.clear(); A.data.materials.append(MAT[mats[0]]); A.data.polygons.foreach_set('material_index',[0]*len(A.data.polygons))
    else: panels(A,[((0,0,z),(0,0,1)) for z in cuts],lambda p: sum(p.z < z for z in cuts),list(mats))
    B = Cloth(A)
    def loop(z, tilt=0, n=60):
        m = [v.co for v in A.data.vertices if abs(v.co.z-z) < .02]; c = sum(m,Vector())/len(m); return [B.ring((c.x,c.y),i*math.tau/n,z,tilt) for i in range(n)]
    return A,B,loop
def rib(C, q):   # the hoodie's knitted cuff
    o = garment(f'Wrist rib.{q}',f'Knit cuff.{q}',C,0,0); return o
dress = lambda o,m: (o.data.materials.clear(),o.data.materials.append(MAT[m]),o)[2]
ringed = lambda K,z,n=96,bend=lambda a: 0: [K.ring(AXIS,i*math.tau/n,z+bend(i*math.tau/n)) for i in range(n)]
# Leather strands hanging from surface hits.
def fringe(name, hits, long, half, mat, C, W, seed=1, out=1):
    R = np.random.default_rng(seed); V = []; F = []; hits = [h for h in hits if h]
    for i,(p,n) in enumerate(hits):
        p,n = np.array(p),np.array(n); n = n*[1,1,.2]; n /= np.linalg.norm(n); s = np.cross(n,[0,0,1.]); s /= np.linalg.norm(s); l = long*R.uniform(.82,1.12); w = R.uniform(-.5,.5)*.02; b = len(V)
        for t,k,o in ((0,1,.003),(.5,.95,.009),(1,.45,.011)):
            for a,d in ((-1,0),(1,0),(1,.0035),(-1,.0035)): V.append(p+s*(half*k*a+w*t*t)+n*(o*out+d)+np.array([0,0,-l*t]))
        for j in (0,4):
            for q in range(4): F.append((b+j+q,b+j+(q+1)%4,b+j+4+(q+1)%4,b+j+4+q))
        F.append((b+8,b+9,b+10,b+11))
    o = make(name,V,F,mat,C,W); fix(o); return o
def button(name, hit, r, high, mat, C, W): return pad(name,hit,r,r,high,mat,C,W,1,6)
def legs(C, name, mat, slim, calm, cuff=.9, low=0):   # trousers cut from the cargo pants
    out = []
    for s,q in ((1,'L'),(-1,'R')):
        L = dress(garment(f'Articulated cargo.{q}',f'{name}.{q}',C,calm,16),mat); P,M = rows(L,46); f = 1-step(.80,.93,P[:,2]); b = 1-step(.2,.42,P[:,2]); k = mix(1,mix(slim,cuff,b),f); P[:,:2] = M[:,:2]+(P[:,:2]-M[:,:2])*k[:,None]; P[:,2] += low*b; move(L,P)
        n = len(P)//46; N = normals(L); i = [r*46+int(np.argmax(s*P[r*46:r*46+46,0]-.35*np.abs(P[r*46:r*46+46,1]-M[r*46,1]))) for r in range(n)]; i = [k for k in i if .19 < P[k,2] < .86]; side = [(Vector(P[k]),Vector(N[k])*(1 if N[k]@(P[k]-M[k]) > 0 else -1)) for k in i[::2]]; out.append((s,q,L,Cloth(L),side))
    dress(garment('Waist yoke',f'{name} seat',C,.4,8),mat); return out
def seat(o, rx, ry, cy):   # the waist fits under what is worn over it, and stays with the body when a thigh lifts
    P = places(o); P = np.array([o.matrix_world@Vector(p) for p in P]); t = step(.78,.89,P[:,2]); q = np.hypot(P[:,0]/rx,(P[:,1]-cy)/ry); k = np.where(q > 1,mix(1,1/np.maximum(q,1),t),1); P[:,0] *= k; P[:,1] = (P[:,1]-cy)*k+cy
    I = o.matrix_world.inverted(); move(o,np.array([I@Vector(p) for p in P])); g = o.vertex_groups.get('Spine') or o.vertex_groups.new(name='Spine'); own = {x.index for x in o.vertex_groups if x.name.startswith('Thigh')}
    for v,w in zip(o.data.vertices,t):
        if w <= 0: continue
        for x in v.groups:
            if x.group in own: x.weight *= 1-w; g.add([v.index],float(w),'REPLACE'); break
def trousers():
    C = collection('Jacked trousers')
    for s in list(bpy.data.collections['04   Snow pants & pass'].objects):
        if s.type != 'MESH' or s.name.startswith(('Pass','Lanyard')) or any(g.name in ('Pass',) for g in s.vertex_groups): continue
        o = s.copy(); o.data = s.data.copy(); o.name = 'Slim '+s.name; C.objects.link(o); seat(o,.186,.139,.045)
def around_leg(L, K, z, n=44): m = [v.co for v in L.data.vertices if abs(v.co.z-z) < .02]; c = sum(m,Vector())/len(m); return [K.ring((c.x,c.y),i*math.tau/n,z) for i in range(n)]

# ---------- plain and racing ----------
def plain():
    C = collection('Plain'); T = body(C,'Plain body',.5,1,.05,.03,.03)
    panels(T,[((0,0,.885),(0,0,1))],lambda p: 0 if p.z > .885 else 1,['jacket','shade']); K = Cloth(T)
    seam('Hem band seam',ringed(K,.885),C,T,close=True)
    zs = np.linspace(.84,1.352,64); strip('Zip guard',[K.front(-.004,z) for z in zs],.016,.004,'shade',C,T); strip('Zip teeth',[K.front(-.004,z) for z in zs],.0032,.0062,'metal',C,T,square=.8)
    for x in (-.024,.016): seam(f'Zip stitch {x}',[K.front(x,z) for z in zs[2:-1]],C,T,r=.0016)
    # A pale chest band that wraps the body, piped above and below.
    b = lambda a: -.018*math.cos(a); strip('Chest band',ringed(K,1.255,110,b),.019,.0032,'light',C,T,True,square=.4)
    for d in (-.021,.021): seam(f'Chest piping {d}',ringed(K,1.255+d,110,b),C,T,r=.0018,close=True)
    for s in (-1,1):
        path = curve([(s*.112,1.09),(s*.138,1.02),(s*.158,.95)],20); strip(f'Pocket welt {s}',[K.front(x,z) for x,z in path],.0125,.006,'shade',C,T); strip(f'Pocket zip {s}',[K.front(x,z) for x,z in path[1:-1]],.0028,.0078,'metal',C,T,square=.8)
        q = 'L' if s > 0 else 'R'; A,B,loop = sleeve(C,'Plain sleeve',q,.45,1); rib(C,q); seam(f'Sleeve seam.{q}',loop(1.33),C,A,r=.002,close=True); seam(f'Cuff seam.{q}',loop(1.0),C,A,close=True); seam(f'Elbow dart.{q}',[h for h in loop(1.17)[:30 if s > 0 else 60][8 if s > 0 else 38:]],C,A,r=.0018)
    pad('Back label',lambda u,v: K.back(u,1.33+v),.026,.011,.003,'dark',C,T,.25); hood_down(C,'shade'); collar(C,T,False)
def racing():
    C = collection('Racing stripes'); T = bpy.data.objects['Plain body']; K = Cloth(T)
    for s in (-1,1):
        for i,(d,w) in enumerate(((.070,.0145),(.096,.0045))):
            strip(f'Front stripe {s} {i}',[K.front(s*(d+.02*max(0,z-1.2)),z) for z in np.linspace(.90,1.40,60)],w,.0042,'stripe',C,T,square=.35)
            strip(f'Back stripe {s} {i}',[K.back(s*d,z) for z in np.linspace(.90,1.42,60)],w,.0042,'stripe',C,T,square=.35)
        q = 'L' if s > 0 else 'R'; A = bpy.data.objects[f'Plain sleeve.{q}']; B = Cloth(A)
        for i,(d,w) in enumerate(((0,.0145),(.027,.0045))): strip(f'Sleeve stripe.{q} {i}',[B.ray((s,-.02-.12*(1-step(.98,1.2,z))+d,z),(-s,0,0)) for z in np.linspace(1.02,1.42,46)],w,.0042,'stripe',C,A,square=.35)
    # A race plate on the back: an oval badge with a chevron.
    pad('Race plate',lambda u,v: K.back(u,1.14+v),.052,.040,.0052,'light',C,T,.8)
    for k in (-.014,.008): strip(f'Chevron {k}',[(h[0]+h[1]*.0045,h[1]) for h in [K.back(x,1.137+k+.5*abs(x)) for x in np.linspace(-.026,.026,17)]],.0055,.003,'orange',C,T)

# ---------- shirtless and jacked ----------
def taut(hits, way):   # way: -1 down the front, 1 down the back
    hits = [h for h in hits if h]; hits.sort(key=lambda h: h[0].z); hull = []
    for h in hits:
        p = (h[0].z,way*h[0].y)
        while len(hull) > 1 and (hull[-1][0]-hull[-2][0])*(p[1]-hull[-2][1])-(hull[-1][1]-hull[-2][1])*(p[0]-hull[-2][0]) >= 0: hull.pop()
        hull.append(p)
    z,y = zip(*hull); out = [(Vector((h[0].x,way*float(np.interp(h[0].z,z,y)),h[0].z)),h[1]) for h in hits]; n = [sum((out[j][1] for j in range(max(0,i-7),min(len(out),i+8))),Vector()).normalized() for i in range(len(out))]; return [(o[0],k) for o,k in zip(out,n)]
def jacked():
    C = collection('Jacked'); B = {'Spine':[ell([0,-.005,1.30],[.235,.150,.175],.06),ell([0,.03,1.10],[.178,.125,.17],.06),ell([0,.045,.955],[.182,.135,.085],.06),cap([0,.0,1.44],[0,-.045,1.60],.105,.088,.07)]}; S = B['Spine']
    for s in (-1,1):
        S += [ell([s*.100,-.120,1.335],[.120,.055,.085],.026,(-.1,0,s*.28)),ell([s*.185,.045,1.235],[.075,.095,.15],.045,(0,s*.25,0)),cap([s*.055,.035,1.50],[s*.215,.02,1.425],.066,.058,.05),ell([s*.100,.115,1.36],[.100,.055,.085],.03,(0,s*.3,-s*.2)),cap([s*.045,.135,1.0],[s*.052,.13,1.22],.036,.040,.028),ell([s*.140,-.045,1.075],[.050,.066,.10],.045,(0,-s*.16,0))]
        S += [ell([s*.043,-.098-[0,.006,.010,.008][i],1.005+i*.066],[.045,.034,.034],.019) for i in range(4)]
        q = 'L' if s > 0 else 'R'; a,e,w = np.array([s*.225,0,1.425]),np.array([s*.322,-.019,1.19]),np.array([s*.37,-.116 if s > 0 else -.085,.956]); m = mix(a,e,.55); f = mix(e,w,.3)
        B[f'Arm.{q}'] = [ell(a+[s*.02,0,-.005],[.098,.112,.118],.03,(0,-s*.3,0)),cap(a,e,.082,.066,.035),ell(m+[0,-.044,.0],[.056,.052,.092],.022,(0,-s*.38,0)),ell(m+[s*.012,.042,.015],[.058,.052,.098],.022,(0,-s*.38,0))]
        B[f'Elbow.{q}'] = [cap(e,w,.064,.047,.035),ell(f+[s*.012,0,0],[.068,.066,.095],.028,(-.35,-s*.2,0))]
    cuts = [cut(cap([0,-.178,1.27],[0,-.165,1.41],.009),.026),cut(cap([0,.172,1.0],[0,.165,1.42],.013),.036),cut(ell([0,-.137,1.045],[.008,.02,.011]),.012)]
    o = sculpt('Muscles',[x for b in B.values() for x in b]+cuts+[('keep',.004,lambda X: .905-X[...,2])],[-.52,-.24,.88],[.52,.24,1.66],'skin',C,cell=.0062,into=flat,bind=B,smooth=3); K = Cloth(o)
    for s in (-1,1):
        button(f'Nipple {s}',lambda u,v,s=s: K.front(s*.118+u,1.300+v),.0095,.0035,'lips',C,'Spine')
        zf = np.linspace(.93,1.45,46); x = lambda z: s*(.085+.085*step(.95,1.42,z)); up = [K.front(x(z),z) for z in zf]; over = [K.ray((s*.17,y,2),(0,0,-1)) for y in np.linspace(-.06,.07,12)]; back = [K.back(s*(.170-.10*step(1.42,1.0,z)),z) for z in np.linspace(1.43,.93,40)]
        up = taut(up,-1); back = taut(back,1)[::-1]
        strip(f'Suspender {s}',up+over+back,.021,.0055,'jacket',C,'Spine',square=.4); strip(f'Suspender line {s}',up+over+back,.0028,.0068,'shade',C,'Spine')
        pad(f'Adjuster {s}',lambda u,v,s=s: (lambda h: h and (h[0]+h[1]*.005,h[1]))(K.front(x(1.13)+u,1.13+v)),.026,.014,.0045,'metal',C,'Spine',.25)
        q = 'L' if s > 0 else 'R'; c = mix(np.array([s*.322,-.019,1.19]),np.array([s*.37,-.116 if s > 0 else -.085,.956]),.86); ring = lambda dz: [K.ring(c[:2],i*math.tau/44,c[2]+dz) for i in range(44)]
        near = lambda R: [h for h in R if h and (h[0]-Vector((c[0],c[1],h[0].z))).length < .1]
        strip(f'Wristband.{q}',near(ring(0)),.034,.013,'white',C,f'Elbow.{q}',True,square=.45); strip(f'Wristband line.{q}',near(ring(.0)),.0045,.0148,'orange',C,f'Elbow.{q}',True)
    waist = [K.ray((0,.045,.935),(math.sin(i*math.tau/90),-math.cos(i*math.tau/90),0)) for i in range(90)]; waist = [(h[0],Vector((h[0].x,h[0].y-.045,0)).normalized()) for h in waist if h]; strip('Waistband',waist,.026,.011,'dark',C,'Spine',True,square=.4); strip('Waistband line',waist,.005,.0125,'light',C,'Spine',True)

# ---------- the outlaw ----------
def outlaw():
    C = collection('Outlaw'); T = dress(body(C,'Suede body',.42,.95,-.04,-.01),'suede'); K = Cloth(T)
    v = lambda a: -.060*abs(math.cos(a))**3; yoke = ringed(K,1.315,128,v); strip('Yoke edge',yoke,.0085,.0045,'hide',C,T,True); seam('Yoke stitch',ringed(K,1.330,128,v),C,T,'tan',.0016,True)
    fringe('Yoke fringe',[h for i,h in enumerate(yoke) if abs(math.sin(i*math.tau/128)) < .93],.135,.0058,'suede',C,T)
    zs = np.linspace(.90,1.36,54); strip('Placket',[K.front(.0,z) for z in zs],.022,.0055,'suede',C,T); F = Cloth(bpy.data.objects['Placket'])
    for x in (-.017,.017): seam(f'Placket stitch {x}',[F.front(x,z) or K.front(x,z) for z in zs[1:-1]],C,T,'tan',.0014)
    for i,z in enumerate(np.linspace(.96,1.33,6)): button(f'Snap {i}',lambda u,v,z=z: F.front(u,z+v),.0095,.0055,'gold',C,T)
    # Shirt collar with long points.
    n = 60; V = []; Fc = []
    for t,o,d in ((0,.0,0),(.5,.004,0),(1,.012,0),(1.0,.024,.006),(.7,.036,.012),(.3,.046,.02)):
        for i in range(n):
            a = .16+(math.tau-.32)*i/(n-1); f = math.cos(a); r = K.ring((0,-.02),a,1.385-.05*f); r = np.array(r[0]) if r else NECK(a,1.39); p = mix(r,NECK(a,1.50-.05*f),t); pt = (max(0,f)**6)*(.05 if d > .01 else 0); V.append(p+np.array([math.sin(a),-f,0])*o+[0,0,-pt])
    for j in range(5):
        for i in range(n-1): Fc.append((j*n+i,j*n+i+1,(j+1)*n+i+1,(j+1)*n+i))
    L = fix(make('Shirt collar',V,Fc,'hide',C,'Spine')); m = L.modifiers.new('Thick','SOLIDIFY'); m.thickness = .008
    for s in (-1,1):
        q = 'L' if s > 0 else 'R'; A,B,loop = sleeve(C,'Suede sleeve',q,.42,.90,(),('suede',)); strip(f'Suede cuff.{q}',loop(.955),.026,.0065,'hide',C,A,True,square=.4); seam(f'Cuff stitch.{q}',loop(.988),C,A,'tan',.0016,True); button(f'Cuff snap.{q}',lambda u,v: (lambda h: h and (h[0]+h[1]*.006,h[1]))(B.ray((s*1,-.12+u,.955+v),(-s,0,0))),.008,.005,'gold',C,A)
        line = [B.ray((s*mix(.34,.43,step(1.36,1.05,z)),1,z),(0,-1,0)) for z in np.linspace(1.36,1.02,30)]; seam(f'Fringe seam.{q}',line,C,A,'hide',.0045); fringe(f'Sleeve fringe.{q}',line,.105,.0055,'suede',C,A,3+s)
    belt = ringed(K,.905,96); strip('Belt',belt,.024,.0085,'hide',C,T,True,square=.4)
    for d in (-.017,.017): seam(f'Belt stitch {d}',[(h[0]+h[1]*.0075+Vector((0,0,d)),h[1]) for h in belt],C,T,'tan',.0014,True)
    for r,h,m in ((.046,.016,'gold'),(.034,.0195,'hide'),(.020,.024,'gold')): pad(f'Buckle {m} {r}',lambda u,v: K.front(u,.905+v),r,r*.74,h,m,C,T,.8)
def jeans():
    C = collection('Jeans')
    for s,q,L,K,side in legs(C,'Jeans','denim',.82,.45,.84):
        for d in (-.004,.004): seam(f'Jeans side.{q} {d}',[(p+Vector((0,d,0)),n) for p,n in side],C,L,'tan',.0016)
        strip(f'Turn-up.{q}',around_leg(L,K,.215),.026,.007,'light',C,L,True,square=.4); seam(f'Turn-up stitch.{q}',[(h[0]+h[1]*.006+Vector((0,0,.018)),h[1]) for h in around_leg(L,K,.215)],C,L,'tan',.0015,True)
        pad(f'Back pocket.{q}',lambda u,v: K.back(s*.140+u,.80+v),.043,.050,.0045,'denim',C,L,.2)
        seam(f'Back pocket stitch.{q}',[(h[0]+h[1]*.0045,h[1]) for h in [K.back(s*.140+u,.81-.35*abs(u)) for u in np.linspace(-.034,.034,17)]],C,L,'tan',.0016); seam(f'Knee crease.{q}',[K.front(x,.60+.3*(x-s*.23)) for x in np.linspace(s*.23-.06,s*.23+.06,16)],C,L,'stitch',.0016)
    for o in C.objects: seat(o,.212,.158,.035)
def skirt(C, name, z0, z1, mat, flare, open_=1.15, trim=None):   # coat tails, for previews: the game drapes its own over the legs
    V = []; F = []; n = 64; m = 16
    for j in range(m+1):
        for i in range(n+1):
            t = j/m; a = open_+(math.tau-2*open_)*i/n; k = 1+flare*t; V.append(((.215*k)*math.sin(a)*(1+.02*math.sin(a*11)*t),.03-(.185*k)*math.cos(a)*(1+.03*math.sin(a*11)*t),mix(z0,z1,t)))
            if i and j: q = j*(n+1)+i; F.append((q-n-2,q-n-1,q,q-1))
    o = make(name,V,F,mat,C,'Spine'); x = o.modifiers.new('Thick','SOLIDIFY'); x.thickness = .012; o['preview'] = True
    if trim: e = [(Vector(V[m*(n+1)+i]),Vector((math.sin(open_+(math.tau-2*open_)*i/n),-math.cos(open_+(math.tau-2*open_)*i/n),0))) for i in range(n+1)]; e = [(Vector(V[j*(n+1)]),e[0][1]) for j in range(m)]+e+[(Vector(V[j*(n+1)+n]),e[-1][1]) for j in range(m-1,-1,-1)]; strip(name+' trim',e,.012,.009,trim,C,'Spine')['preview'] = True
def front_open(C, T, K, shirt, half, top=1.40):   # an undershirt showing down an open front
    zs = np.linspace(.90,top,54); wide = lambda t: half*(1+.55*t); strip('Shirt front',[K.front(0,z) or K.front(0,1.36) for z in zs if K.front(0,z)],wide,.0035,shirt,C,T,sides=16,square=.35)
    return [z for z in zs if K.front(0,z)],wide
# ---------- captain shred ----------
def pirate():
    C = collection('Captain'); T = body(C,'Coat body',.42,.96,.0,.0); panels(T,[((0,0,1.445),(0,-.35,1))],lambda p: int(p.z-.35*p.y > 1.445 and p.y < .10),['captain','linen']); K = Cloth(T); zs,wide = front_open(C,T,K,'navy',.038)
    for i,z in enumerate(np.linspace(.97,1.27,5)): button(f'Vest button {i}',lambda u,v,z=z: (lambda h: h and (h[0]+h[1]*.003,h[1]))(K.front(u,z+v)),.0085,.006,'gold',C,T)
    for s in (-1,1):
        e = lambda d: [h for h in (K.front(s*(wide(i/(len(zs)-1))+d),z) for i,z in enumerate(zs)) if h]; strip(f'Gold edge {s}',e(.008),.0085,.0075,'gold',C,T); strip(f'Gold cord {s}',e(.024),.0024,.0045,'gold',C,T)
        for i,z in enumerate(np.linspace(.97,1.29,6)):
            x0 = s*(wide((z-.90)/.5)+.030); strip(f'Buttonhole {s} {i}',[K.front(x0+s*t,z) for t in np.linspace(0,.055,9)],.0048,.0042,'gold',C,T); button(f'Coat button {s} {i}',lambda u,v,x=x0+s*.066,z=z: K.front(x+u,z+v),.0125,.009,'gold',C,T)
        q = 'L' if s > 0 else 'R'; A,B,loop = sleeve(C,'Coat sleeve',q,.42,.95,(),('captain',))
        # Deep turned-back cuffs.
        cuff = loop(1.015,0,64); strip(f'Turned cuff.{q}',cuff,.062,.021,'navy',C,A,True,sides=10,square=.3)
        for d in (-.046,.046): strip(f'Cuff braid.{q} {d}',[(h[0]+h[1]*.0145+Vector((0,0,d)),h[1]) for h in cuff],.0062,.0055,'gold',C,A,True)
        for i,d in enumerate((-.028,0,.028)): h0 = cuff[14 if s > 0 else 50]; button(f'Cuff button.{q} {i}',lambda u,v,h=h0,d=d: (h[0]+Vector((-h[1].y*u,h[1].x*u,v+d))+h[1]*.020,h[1]),.0105,.008,'gold',C,A)
        lace = loop(.945); fringe(f'Lace.{q}',lace,.042,.0085,'linen',C,A,9)
        # Epaulettes: a braided board with a fringe of bullion.
        top = [B.ray((s*x,.0,2),(0,0,-1)) for x in np.linspace(.17,.30,14)]; strip(f'Epaulette board.{q}',top,lambda t: .040+.040*step(.40,.90,t),.017,'gold',C,A,sides=12,square=.4)
        rim = [np.array([s*(.262+.080*math.sin(a)),.0-.084*math.cos(a)]) for a in np.linspace(-.2,math.pi+.2,34)]; edge = [B.ray((x,y,2),(0,0,-1)) for x,y in rim]; strip(f'Epaulette rim.{q}',edge,.0105,.020,'gold',C,A); fringe(f'Bullion.{q}',[(h[0]+Vector((0,0,.006)),Vector((h[0].x-s*.24,h[0].y,.0)).normalized()) for h in edge if h],.085,.0062,'gold',C,A,11,5)
    # Stand collar with gold edge, over a lace cravat.
    n = 56; V = []; Fc = []
    for t,o in ((0,.004),(.4,.012),(.8,.022),(1,.034)):
        for i in range(n): a = .50+(math.tau-1.0)*i/(n-1); f = math.cos(a); r = K.ring((0,-.02),a,1.385-.05*f); r = np.array(r[0]) if r else NECK(a,1.39); V.append(mix(r,NECK(a,1.545-.03*f),t)+np.array([math.sin(a),-f,0])*o)
    for j in range(3):
        for i in range(n-1): Fc.append((j*n+i,j*n+i+1,(j+1)*n+i+1,(j+1)*n+i))
    L = fix(make('Coat collar',V,Fc,'captain',C,'Spine')); L.modifiers.new('Thick','SOLIDIFY').thickness = .010
    out = lambda i,j: Vector(V[j*n+i]); d = lambda i: Vector((math.sin(.50+(math.tau-1.0)*i/(n-1)),-math.cos(.50+(math.tau-1.0)*i/(n-1)),0)); strip('Collar braid',[(out(0,j),d(0)) for j in range(4)]+[(out(i,3),d(i)) for i in range(1,n-1)]+[(out(n-1,j),d(n-1)) for j in (3,2,1,0)],.007,.007,'gold',C,'Spine')
    fall = [cap([-.028,-.215,1.415],[-.050,-.224,1.265],.030,.040,.012),cap([.028,-.215,1.415],[.050,-.224,1.265],.030,.040,.012),cap([0,-.222,1.415],[0,-.236,1.235],.030,.046,.012),keep(('',0,lambda X: 1.225+.5*np.abs(X[...,0])-X[...,2]),.008),cap([-.05,-.222,1.425],[.05,-.222,1.425],.033,.033,.012),cap([-.12,-.13,1.455],[-.05,-.215,1.43],.034,.033,.02),cap([.12,-.13,1.455],[.05,-.215,1.43],.034,.033,.02)]
    sculpt('Cravat',fall,[-.18,-.31,1.19],[.18,-.07,1.51],'linen',C,'Spine',.0046,lambda X: .0050*np.sin(X[...,0]*210)*step(1.42,1.36,X[...,2])+.0022*np.sin(X[...,2]*170)*step(1.38,1.42,X[...,2]),flat,1); button('Cravat pin',lambda u,v: (Vector((u,-.257,1.425+v)),Vector((0,-1,.1)).normalized()),.014,.012,'gold',C,'Spine')
    sash = ringed(K,.905,96); strip('Sash',sash,.036,.011,'red',C,T,True,sides=12,square=.5)
    for i,k in enumerate((-.014,.004,.019)): seam(f'Sash fold {i}',[(h[0]+h[1]*.009+Vector((0,0,k+.004*math.sin(j*.4))),h[1]) for j,h in enumerate(sash)],C,T,'bandana',.0030,True)
    pad('Sash buckle',lambda u,v: K.front(u,.905+v),.042,.040,.020,'gold',C,T,.35); pad('Buckle middle',lambda u,v: K.front(u,.905+v),.026,.024,.023,'navy',C,T,.35); skirt(C,'Coat tails',.90,.47,'captain',.16,1.15,'gold')
def breeches():
    C = collection('Breeches')
    for s,q,L,K,side in legs(C,'Breeches','navy',.84,.42,.84):
        strip(f'Breeches braid.{q}',side,.0085,.0042,'gold',C,L); seam(f'Knee band.{q}',around_leg(L,K,.40),C,L,'stitch',.0030,True)

    for o in C.objects: seat(o,.212,.158,.035)
# ---------- packs ----------
def rucksack(name, cloth_, line, patrol):
    C = collection(name); y = .325; Z = 1.175; main = [box([0,y,Z],[.170,.082,.205],.07,.03),box([0,y+.080,Z-.065],[.128,.040,.100],.034,.022),cap([-.10,y-.01,Z+.195],[.10,y-.01,Z+.195],.052,.052,.05),box([0,y-.075,Z],[.150,.03,.19],.03,.03)]
    o = sculpt('Pack body',main,[-.22,.18,.92],[.22,.50,1.45],cloth_,C,'Spine',.0058,lambda X: .0035*np.exp(-((X[...,2]-(Z+.105))/.006)**2)+.0022*np.sin(X[...,0]*26+X[...,2]*17)*np.sin(X[...,2]*23),flat); K = Cloth(o); T = bpy.data.objects['01 / Oversized hoodie']
    hit = lambda x,z: K.back(x,z)
    arc = [hit(x,Z+.095) for x in np.linspace(-.150,.150,30)]; strip('Lid zip',arc,.0075,.0045,'black',C,'Spine'); strip('Lid teeth',arc,.0024,.0062,'metal',C,'Spine'); strip('Lid pull',[hit(.118,Z+.090-.010*i) for i in range(5)],.005,.007,line,C,'Spine',lift=.003)
    u = curve([(-.105,Z-.13),(-.112,Z-.02),(-.07,Z+.03),(.07,Z+.03),(.112,Z-.02),(.105,Z-.13)],44); strip('Pocket zip',[hit(x,z) for x,z in u],.0060,.0040,'black',C,'Spine')
    for s in (-1,1):
        strip(f'Compression strap {s}',[K.ray((s,yy,Z-.005),(-s,0,0)) for yy in np.linspace(.265,.385,9)],.0105,.0045,'black',C,'Spine'); pad(f'Strap buckle {s}',lambda a,b,s=s: K.ray((s,.33+a,Z-.005+b),(-s,0,0)),.018,.016,.009,'dark',C,'Spine',.25)
        # Padded shoulder straps over the jacket and back under the arm.
        B = Cloth(T); f = [B.front(s*(.165-.012*step(1.0,1.3,z)),z) for z in np.linspace(1.00,1.39,26)]; pts = [np.array(h[0])+np.array(h[1])*.014 for h in f if h]; pts += [np.array(p) for p in ([s*.158,-.10,1.475],[s*.155,-.02,1.500],[s*.150,.08,1.490],[s*.140,.18,1.425],[s*.130,.255,1.335])]; pts = [np.array([s*.150,.27,1.02]),np.array([s*.215,.17,1.03]),np.array([s*.246,.03,1.03]),np.array([s*.212,-.09,1.02])]+pts
        P = curve(pts[::1],64); c = np.array([0,.02,0]); N = [Vector((p[0]*1.1,p[1]-.02,max(0,(p[2]-1.36)*4))).normalized() for p in P]; strip(f'Shoulder strap {s}',list(zip(map(Vector,P),N)),lambda t: .013+.013*step(.28,.42,t),.015,cloth_ if patrol else 'dark',C,'Spine',sides=10,square=.4,lift=.004)
        strip(f'Strap webbing {s}',[(Vector(p)+n*.018,n) for p,n in list(zip(P,N))[24:56]],.0065,.004,line,C,'Spine')
    ch = [B.front(x,1.225) for x in np.linspace(-.165,.165,24)]; strip('Sternum strap',[(h[0]+h[1]*.022,h[1]) for h in ch],.0085,.004,'black',C,'Spine'); h = ch[12]; pad('Sternum clip',lambda u,v: (Vector((u,h[0].y-.024,1.225+v)),Vector((0,-1,0))),.017,.013,.009,'dark',C,'Spine',.3)
    strip('Haul loop',[(Vector(p),Vector((0,0,1))) for p in curve([(-.04,y-.02,Z+.235),(-.03,y-.02,Z+.268),(.03,y-.02,Z+.268),(.04,y-.02,Z+.235)],18)],.010,.006,'black',C,'Spine')
    if patrol:
        for n,w,l in (('up',.019,.062),('across',.062,.019)): pad(f'Cross {n}',lambda a,b: hit(a,Z-.055+b),w,l,.0055 if n == 'up' else .0056,'white',C,'Spine',.12)
        for z in (Z+.150,Z-.178): strip(f'Reflector {z:.2f}',[hit(x,z) for x in np.linspace(-.145,.145,26)],.0105,.0035,'white',C,'Spine')
        # A radio on the strap and a shovel handle lashed to the side.
        sculpt('Radio',[box([.166,-.215,1.33],[.022,.015,.040],.007,.004),cap([.178,-.215,1.36],[.178,-.215,1.43],.0052,.0045,.004)],[.12,-.25,1.27],[.21,-.18,1.45],'black',C,'Spine',.0030,None,flat,1)
        sculpt('Shovel',[cap([-.198,.335,1.0],[-.198,.335,1.40],.012,.012,.006),cap([-.198,.295,1.415],[-.198,.375,1.415],.013,.013,.012)],[-.23,.26,.97],[-.165,.41,1.45],'metal',C,'Spine',.0036,None,flat,1)
    else:
        pad('Pack label',lambda a,b: hit(a,Z+.062+b),.030,.011,.0035,line,C,'Spine',.25)
        for i,x in enumerate((-.055,-.02,.015,.05)): strip(f'Daisy chain {i}',[hit(x+d,Z-.075) for d in np.linspace(-.014,.014,6)],.008,.005,'black',C,'Spine')
backpack = lambda: rucksack('Backpack','pack','board',False)
patrol = lambda: rucksack('Patrol pack','red','white',True)
# ---------- headgear ----------
W_ = lambda x,y,z: Vector(head([x,y,z])); dirw = lambda x,y,z: W_(x,y,z)-W_(0,0,0)
def outward(K, a, y, c=(0,-.01)): d = dirw(math.sin(a),0,math.cos(a)); return K.ray(W_(c[0],y,c[1])+d,-d)
within = lambda K,y,n=96,bend=lambda a: 0,c=(0,-.014): [(h[0],-h[1]) for h in (K.ray(W_(c[0],y+bend(i*math.tau/n),c[1]),dirw(math.sin(i*math.tau/n),0,math.cos(i*math.tau/n))) for i in range(n)) if h]   # from inside, so a curled brim is not in the way
halo = lambda K,y,n=84,bend=lambda a: 0: [outward(K,i*math.tau/n,y+bend(i*math.tau/n)) for i in range(n)]
OB = lambda n: Cloth(bpy.data.objects[n])
grain = lambda n,d,cy=0: (lambda X: d*step(.015,.07,np.hypot(X[...,0],X[...,2]+.02))*np.sin(np.arctan2(X[...,0],X[...,2]+.02)*n+X[...,1]*14)*(.6+.4*np.sin(X[...,1]*37+X[...,0]*21)))
def hood_up():
    C = collection('Hood'); hole = ell([.004,-.018,.195],[.196,.150,.186]); outer = [ell([0,.026,-.022],[.186,.200,.186],.04),ell([0,.115,-.130],[.095,.095,.080],.08),cap([-.105,-.165,-.03],[.105,-.165,-.03],.092,.092,.07),cap([-.07,-.185,.075],[.07,-.185,.075],.060,.060,.06)]
    o = sculpt('Hood shell',outer+[cut(hole,.022),cut(ell([0,.022,-.010],[.166,.178,.166]),.012),cut(cap([0,-.10,.0],[0,-.30,.0],.128,.128),.012)],[-.24,-.27,-.26],[.24,.26,.21],'jacket',C,cell=.0052,fold=lambda X: .0038*np.sin(X[...,1]*40+X[...,2]*24)*(X[...,2] < .06)); K = Cloth(o)
    top = lambda x: [K.ray(W_(x,0,0)+dirw(0,math.sin(t),math.cos(t))*.6,-dirw(0,math.sin(t),math.cos(t))) for t in np.linspace(1.10,2.95,56)]
    for x in (-.050,.050): seam(f'Hood panel seam {x}',top(x),C,'Head',r=.0024)
    # A rolled edge round the face, with a cord running through it.
    full = lambda X: field(outer,X); rim = []
    for t in np.linspace(0,math.tau,72,endpoint=False):
        ks = np.linspace(.55,1.25,140); zs = np.linspace(-.05,.23,140); best = None
        d = np.array([math.sin(t)*.165,math.cos(t)*.132]); P = np.stack([np.broadcast_to(ks[:,None]*d[0],(140,140)),np.broadcast_to(-.018+ks[:,None]*d[1],(140,140)),np.broadcast_to(zs[None],(140,140))],-1); e = np.abs(full(P))+np.abs(hole[2](P)); i = np.unravel_index(e.argmin(),e.shape); rim.append(P[i])
    rim = np.array(rim); 
    for _ in range(5): rim = .5*rim+.25*(np.roll(rim,1,0)+np.roll(rim,-1,0))
    N = [dirw(math.sin(t)*.55,math.cos(t)*.55,.8).normalized() for t in np.linspace(0,math.tau,72,endpoint=False)]; strip('Hood rim',[(W_(*p),n) for p,n in zip(rim,N)],.0135,.0125,'jacket',C,'Head',True,sides=12,square=1,sink=.010)
    for s in (-1,1):
        e = K.ray(W_(s*.066,-.182,.6),-dirw(0,0,1)); pad(f'Hood eyelet {s}',lambda u,v: K.ray(W_(s*.066+u,-.182+v,.6),-dirw(0,0,1)),.010,.010,.0055,'metal',C,'Head',1,6); c = curve([[s*.066,-.182,.150],[s*.069,-.215,.162],[s*.066,-.270,.160],[s*.071,-.320,.158]],18); strip(f'Hood cord {s}',[(W_(*p),dirw(0,0,1)) for p in c],.0052,.0052,'dark',C,'Head',square=1,sink=.0052); q = c[-1]; strip(f'Hood toggle {s}',[(W_(q[0],q[1]-.004*i,q[2]),dirw(0,0,1)) for i in range(5)],.0075,.0075,'metal',C,'Head',square=1,sink=.0075)
def summit():
    C = collection('Summit beanie')
    for n in ('Beanie crown','Fisherman rib','Folded knit','Folded knit.001'): o = garment(n,f'Summit {n}',C,0,0)
    K = OB('Summit Beanie crown')
    for y,m,w in ((.128,'white',.0115),(.155,'orange',.0125)):
        b = halo(K,y,120); r = [(h[0],h[1]) for h in b if h]; strip(f'Knit band {m}',r,w,.0030,m,C,'Head',True,sides=10,square=.35)
    c = np.array([0,.232,-.006]); S = [ell(c,[.050,.048,.050],.01)]
    for i in range(210): y = 1-2*(i+.5)/210; a = i*2.39996; r = math.sqrt(1-y*y); d = np.array([r*math.cos(a),y,r*math.sin(a)]); S.append(cap(c+d*.040,c+d*(.058+.004*math.sin(i*7.)),.0080,.0056,.005))
    sculpt('Pom',S,c-.078,c+.078,'pom',C,cell=.0034,smooth=1); strip('Pom base',[(W_(math.sin(t)*.022,.198,-.006+math.cos(t)*.022),dirw(math.sin(t),.3,math.cos(t))) for t in np.linspace(0,math.tau,24,endpoint=False)],.006,.005,'grey',C,'Head',True)
def scalp(C, mat, name='Hair base'):   # hair cropped close to the head, clear of the face
    return sculpt(name,[ell([0,.040,-.018],[.140,.128,.140],.03),ell([0,-.055,-.070],[.112,.075,.078],.05),cut(box([0,-.06,.125],[.22,.135,.105],.02),.02)],[-.17,-.15,-.18],[.17,.2,.15],mat,C,cell=.0046,fold=grain(46,.0030))
def sweatband():
    C = collection('Sweatband'); S = [ell([0,.062,-.018],[.140,.120,.138],.03),cut(box([0,-.05,.125],[.22,.110,.085],.02),.02)]
    R = np.random.default_rng(5)
    for n,rad,y,h,tilt in ((1,0,.165,.125,.05),(6,.055,.155,.125,.42),(11,.098,.125,.115,.85),(15,.122,.085,.085,1.45)):
        for i in range(n): a = i*math.tau/n+rad*9; d = np.array([math.sin(a)*tilt+R.normal()*.08,1,math.cos(a)*tilt+R.normal()*.08-.06]); d *= h*R.uniform(.88,1.12)/np.linalg.norm(d); b = np.array([math.sin(a)*rad,y,math.cos(a)*rad-.018]); S += [cap(b,b+d*.6,.034,.020,.014),cap(b+d*.6,b+d,.020,.0035,.004)]
    sculpt('Spiky hair',S,[-.27,-.08,-.28],[.27,.33,.27],'spikes',C,cell=.0048,fold=grain(54,.0024)); scalp(C,'spikes'); wrap = sculpt('Band core',[ell([0,.075,-.008],[.150,.21,.155])],[-.17,.03,-.18],[.17,.12,.17],'white',C,cell=.0065); K = Cloth(wrap)
    t = lambda y: halo(K,y,96); strip('Terry band',t(.080),.033,.015,'orange',C,'Head',True,sides=14,square=.5)
    for i,y in enumerate((.071,.089)): strip(f'Terry line {i}',t(y),.0042,.0172,'white',C,'Head',True)
    for y in (.052,.108): seam(f'Terry edge {y}',[(h[0]+h[1]*.0125,h[1]) for h in t(y)],C,'Head','orange',.0034,True)
    bpy.data.objects.remove(wrap)
def cowboy():
    C = collection('Cowboy hat'); crown = [ell([0,.15,-.014],[.136,.132,.156],.03),cut(cap([0,.306,-.12],[0,.300,.10],.036),.045),cut(ell([-.122,.272,.066],[.040,.042,.09]),.045),cut(ell([.122,.272,.066],[.040,.042,.09]),.045),keep(above(.042),.015)]
    rise = lambda x,z: .080+1.75*x*x-.55*np.maximum(0,z)**2-.25*np.maximum(0,-z)**2
    brim = ('add',.030,lambda X: .62*np.maximum((np.hypot(X[...,0]/.272,(X[...,2]+.01)/.305)-1)*.25,np.abs(X[...,1]-rise(X[...,0],X[...,2]))-.0095))
    o = sculpt('Felt hat',[*crown,brim],[-.31,.02,-.34],[.31,.30,.33],'felt',C,cell=.0050,fold=lambda X: .0010*np.sin(X[...,0]*90)*np.sin(X[...,2]*80)); K = Cloth(o); dn = lambda x,z: K.ray(W_(x,.5,z),dirw(0,-1,0))
    a = np.linspace(0,math.tau,120,endpoint=False); strip('Brim binding',[(W_(.268*math.sin(t),float(rise(np.array(.268*math.sin(t)),np.array(.300*math.cos(t)-.01))),.300*math.cos(t)-.01),dirw(math.sin(t),0,math.cos(t)).normalized()) for t in a],.0115,.008,'hide',C,'Head',True,sides=10,sink=.008); seam('Brim stitch',[dn(.243*math.sin(t),.273*math.cos(t)-.01) for t in a],C,'Head','tan',.0020,True)
    b = within(K,.124); strip('Hat band',b,.0165,.0065,'hide',C,'Head',True,sides=10,square=.4)
    for i in range(0,len(b)-3,8): h = b[i]; pad(f'Concho {i}',lambda u,v,h=h: (h[0]+Vector((-h[1].y*u,h[1].x*u,v))+h[1]*.0055,h[1]),.0115,.0115,.0085,'gold',C,'Head',1,6)
    # Hair at the back, and the knot of the bandana.
    scalp(C,'hair'); L = [cap([math.sin(t)*.115,-.055,math.cos(t)*.115-.03],[math.sin(t)*.128,-.145-.022*(i%2),math.cos(t)*.128-.035],.026,.006,.012) for i,t in enumerate(np.linspace(math.pi-1.35,math.pi+1.35,11))]; sculpt('Hair ends',L,[-.17,-.2,-.2],[.17,0,.06],'hair',C,cell=.0046,fold=grain(46,.0022))
    sculpt('Bandana knot',[ell([0,-.118,-.180],[.030,.024,.022],.01),cap([-.004,-.122,-.182],[-.055,-.205,-.205],.012,.028,.010),cap([.004,-.122,-.182],[.050,-.215,-.200],.012,.026,.010)],[-.11,-.27,-.25],[.11,-.07,-.13],'gaiter',C,cell=.0040,fold=lambda X: .0024*np.sin(X[...,0]*150+X[...,1]*60))
def bare_head(C, tag):
    S = [ell([0,.012,-.006],[.123,.140,.128],.04),ell([0,-.074,.034],[.082,.068,.078],.05),ell([0,-.118,.080],[.034,.022,.025],.026),cap([-.056,.040,.103],[.056,.040,.103],.017,.017,.025),cut(ell([-.050,.010,.136],[.031,.020,.024]),.022),cut(ell([.050,.010,.136],[.031,.020,.024]),.022),
         cap([0,.024,.118],[0,-.032,.141],.0090,.0140,.014),ell([0,-.038,.144],[.0150,.0125,.0125],.010),ell([-.0160,-.043,.131],[.0110,.0095,.0130],.007),ell([.0160,-.043,.131],[.0110,.0095,.0130],.007),ell([-.070,-.034,.082],[.035,.023,.029],.03),ell([.070,-.034,.082],[.035,.023,.029],.03),
         ell([0,-.082,.100],[.036,.022,.024],.018),cap([-.020,-.0760,.1175],[-.005,-.0730,.1235],.0058,.0068,.005),cap([.020,-.0760,.1175],[.005,-.0730,.1235],.0058,.0068,.005),cap([-.012,-.0890,.1165],[.012,-.0890,.1165],.0070,.0070,.008),cut(cap([-.028,-.0820,.121],[.028,-.0820,.121],.0020),.005),
         *[ell([s*.127,-.012,-.010],[.013,.036,.025],.010,(0,-s*.35,0)) for s in (-1,1)],*[cut(ell([s*.139,-.010,-.004],[.008,.022,.013]),.008) for s in (-1,1)],cap([0,-.09,-.02],[0,-.25,-.03],.074,.082,.04)]
    lip = lambda x,y,z: int(z > .105 and abs(x) < .0245*math.sqrt(max(0,1-((y+.0825)/.0145)**2)))
    return sculpt(f'{tag} face',S,[-.17,-.29,-.17],[.17,.18,.18],['skin','lips'],C,cell=.0028,choose=lip,smooth=2)
def tricorn():
    C = collection('Pirate hat'); bare_head(C,'Pirate'); crown = [ell([0,.112,-.012],[.142,.118,.148],.03),keep(above(.070),.012)]; flaps = []; walls = []
    for i in range(3):
        a = math.pi+i*math.tau/3; nx,nz = math.sin(a),math.cos(a)
        def wall(X, nx=nx, nz=nz): o = X[...,0]*nx+(X[...,2]+.01)*nz-.138-.42*(X[...,1]-.09); v = np.abs(X[...,0]*nz-(X[...,2]+.01)*nx); top = .202-.60*v*v+6*v**4; return .8*np.maximum.reduce([np.abs(o)-.0095,v-.242-.2*(X[...,1]-.09),X[...,1]-top,.074-X[...,1]])
        flaps.append(('add',.022,wall)); walls.append((nx,nz))
    o = sculpt('Tricorn',[*crown,*flaps],[-.31,.04,-.31],[.31,.29,.31],'tricorn',C,cell=.0048,fold=lambda X: .0008*np.sin(X[...,0]*95)*np.sin(X[...,2]*85)); K = Cloth(o)
    for i,(nx,nz) in enumerate(walls):   # gold lace along the top of each side, and a line under it
        for d,w,h,m in ((0,.0100,.0085,'gold'),(-.026,.0032,.0035,'gold')):
            P = []
            for v in np.linspace(-.238,.238,48): y = .202-.60*v*v+6*v**4+d-.004*(d < 0); q = .138+.42*(y-.09)+(.0085 if d else 0); P.append((W_(nx*q+nz*v,y,nz*q-nx*v-.01),dirw(nx,0,nz).normalized() if d else dirw(nx*.2,1,nz*.2).normalized()))
            strip(f'Gold lace {i} {d}',P,w if not d else w,h,m,C,'Head',sink=.006 if not d else .0015)
    # A skull and crossed bones on the back, where the player sees it.
    nx,nz = walls[0]; at = lambda u,v,o=0: [nx*(.138+.42*(v-.09)+.012+o)+nz*u,v,nz*(.138+.42*(v-.09)+.012+o)-nx*u-.01]
    sculpt('Skull',[ell(at(0,.150),[.030,.026,.016],.008),ell(at(0,.126),[.0185,.0135,.0130],.010),cut(ell(at(-.0115,.147,.012),[.0080,.0090,.014]),.003),cut(ell(at(.0115,.147,.012),[.0080,.0090,.014]),.003),cut(ell(at(0,.1335,.013),[.0035,.0050,.012]),.002),*[c for q in (-1,1) for c in (cap(at(-q*.052,.102,-.003),at(q*.052,.168,.001),.0055,.0055,.002),ell(at(-q*.054,.098,-.003),[.009,.009,.008],.004),ell(at(q*.054,.172,.001),[.009,.009,.008],.004))]],[-.09,.07,-.24],[.09,.20,-.10],'linen',C,cell=.0026,smooth=1)
    # One good eye, one patch, brows, beard and moustache.
    sculpt('Eye',[ell([-.050,.010,.103],[.0200,.0180,.0200])],[-.08,-.02,.07],[-.02,.04,.13],'eye',C,cell=.0026)
    for n,r,z,m in (('Iris',.0090,.1190,'iris'),('Pupil',.0046,.1222,'black')): sculpt(n,[ell([-.0485,.0095,z],[r,r,.0045])],[-.07,-.01,.10],[-.03,.03,.14],m,C,cell=.0018)
    sculpt('Eyelids',[ell([-.050,.0230,.1035],[.0245,.0090,.0215],.004,(0,0,-.10)),ell([-.050,-.0060,.1015],[.0225,.0070,.0200],.004)],[-.09,-.03,.06],[-.01,.05,.14],'skin',C,cell=.0026)
    sculpt('Eyepatch',[ell([.050,.010,.122],[.034,.031,.011],.004)],[.0,-.04,.10],[.10,.06,.15],'black',C,cell=.0030,smooth=1); HK = OB('Pirate face'); strip('Patch strap',[(lambda h: h and (h[0]+h[1]*.0015,h[1]))(outward(HK,t,.040+.022*math.sin(-t+.35),(0,0))) for t in np.linspace(.62,math.tau-.28,64)],.0058,.0040,'black',C,'Head')
    S = [ell([0,-.104,.052],[.094,.050,.076],.03),cap([-.082,-.030,.052],[-.074,-.095,.062],.017,.026,.02),cap([.082,-.030,.052],[.074,-.095,.062],.017,.026,.02)]
    for i in range(13): x = (i-6)*.0155; S.append(cap([x,-.115,.092-abs(x)*.45],[x*.92,-.205-.045*math.cos(x*15)-.012*(i%2),.108-abs(x)*.5],.021,.0045,.010))
    S += [cut(ell([0,-.082,.128],[.032,.015,.030]),.008)]
    sculpt('Beard',S,[-.13,-.29,-.05],[.13,.0,.17],'dark hair',C,cell=.0044,fold=lambda X: .0026*np.sin(X[...,0]*230+X[...,1]*18),smooth=1); sculpt('Moustache',[c for q in (-1,1) for c in (cap([q*.004,-.0600,.1360],[q*.034,-.0660,.1260],.0090,.0085,.004),cap([q*.034,-.0660,.1260],[q*.058,-.0560,.1080],.0085,.0055,.004),cap([q*.058,-.0560,.1080],[q*.070,-.0400,.1010],.0055,.0025,.003))],[-.09,-.09,.08],[.09,-.02,.16],'dark hair',C,cell=.0030,fold=lambda X: .0014*np.sin(X[...,1]*420),smooth=1)
    sculpt('Brows',[c for q in (-1,1) for c in (cap([q*.082,.040,.106],[q*.052,.050,.126],.0060,.0085,.004),cap([q*.052,.050,.126],[q*.024,.041,.133],.0085,.0070,.004))],[-.11,.02,.08],[.11,.08,.16],'dark hair',C,cell=.0030,fold=lambda X: .0012*np.sin(X[...,0]*400+X[...,1]*200),smooth=1)
    scalp(C,'dark hair'); sculpt('Ponytail',[cap([0,-.070,-.135],[0,-.180,-.185],.034,.030,.02),cap([0,-.180,-.185],[.010,-.290,-.195],.030,.006,.01)],[-.07,-.33,-.25],[.07,-.02,-.08],'dark hair',C,cell=.0044,fold=lambda X: .0026*np.sin(X[...,0]*210+X[...,2]*120)); sculpt('Ribbon',[cap([-.004,-.120,-.166],[-.052,-.112,-.186],.010,.020,.006),cap([.004,-.120,-.166],[.052,-.112,-.186],.010,.020,.006),ell([0,-.118,-.172],[.040,.014,.038],.006)],[-.09,-.16,-.23],[.09,-.07,-.12],'bandana',C,cell=.0036)
SKINS = [trousers,hood_up,summit,sweatband,cowboy,tricorn,shell,helmet,plain,racing,jacked,outlaw,jeans,pirate,breeches,backpack,patrol]

for f in SKINS: f()
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE,'Glacier-Skins.blend'),compress=True)
print('SAVED',{c.name:len(c.objects) for c in bpy.data.collections})
