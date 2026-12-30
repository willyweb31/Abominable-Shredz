# Builds one snowboard and photographs it on a small patch of snow. One board and one Blender at a time, to spare the Mac's memory.
#   /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python blender/boards.py -- guitar out-prefix view ...
#   ... --python blender/boards.py -- guitar pack     writes web/skins/board-guitar.js
#   SAMPLES=160 SCALE=1 by default: a quick preview, about 7 seconds and 1 GB. Raise them only for a board Will has approved.
#   DENOISE=1 cleans up grain but takes over 3 GB. GPU=0 renders on the processor: less memory, four times slower.
# Measured in the deck's own space from web/index.html: x across, y up, z along, with the nose at -z.
# Shapes are built at the size the game will use, so there is nothing to subdivide or simplify.
import bpy, bmesh, math, os, subprocess, sys
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

ARGS = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
BOARDS = {}   # name -> the function that builds it
others = [p for p in subprocess.run(['pgrep','-f','MacOS/Blender .*--background'],capture_output=True,text=True).stdout.split() if int(p) != os.getpid()]
if others: sys.exit('Another Blender is already running in the background. Let it finish first.')

bpy.ops.wm.read_factory_settings(use_empty=True); SC = bpy.context.scene
def lin(h): c = np.array([int(h[i:i+2],16)/255 for i in (1,3,5)]); return np.where(c <= .04045,c/12.92,((c+.055)/1.055)**2.4)
step = lambda a,b,x: (lambda t: t*t*(3-2*t))(np.clip((np.asarray(x,float)-a)/(b-a),0,1))
mix = lambda a,b,t: a+(b-a)*t
KICK = .095   # how far the tips rise
def bend(z): return KICK*np.maximum(0,(np.minimum(.8,np.abs(z))-.55)/.25)**2
BOOTS = [(-.13,.14,-.29,-.12),(-.13,.14,.13,.27)]   # x and z the bindings cover: nothing there may rise above .055

# ---------- materials ----------
MAT = {}
def material(name, color, rough, grain=None, **more):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough; MAT[name] = m; N,L = t.nodes.new,t.links.new
    for k,v in more.items(): b.inputs[k.replace('_',' ')].default_value = v
    def times(a, c): x = N('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; L(a,x.inputs[6]); x.inputs[7].default_value = (1,1,1,1); (L(c,x.inputs[7]) if not isinstance(c,tuple) else setattr(x.inputs[7],'default_value',c)); return x.outputs[2]
    a = N('ShaderNodeVertexColor'); a.layer_name = 'tint'; out = times(a.outputs[0],(*color,1))
    if grain:   # long streaks down the wood
        g = N('ShaderNodeTexCoord'); p = N('ShaderNodeMapping'); p.inputs['Scale'].default_value = (grain[0],grain[1],grain[0]*.4); n = N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 1; n.inputs['Detail'].default_value = 5; r = N('ShaderNodeMapRange'); r.inputs[1].default_value = .3; r.inputs[2].default_value = .7; r.inputs[3].default_value = 1-grain[2]; r.inputs[4].default_value = 1+grain[2]*.4
        L(g.outputs['Object'],p.inputs['Vector']); L(p.outputs[0],n.inputs['Vector']); L(n.outputs[0],r.inputs[0]); out = times(out,r.outputs[0])
    L(out,b.inputs['Base Color'])

# ---------- shapes ----------
def curve(P, closed=True, n=16):   # a smooth run through the points
    P = np.array(P,float); k = len(P); out = []
    for i in range(k if closed else k-1):
        a,b,c,d = [P[(i+j)%k] if closed else P[min(max(i+j,0),k-1)] for j in (-1,0,1,2)]; ta,tb,tc = [max(np.linalg.norm(q-p),1e-6)**.5 for p,q in ((a,b),(b,c),(c,d))]
        m1 = (c-b)+tb*((b-a)/ta-(c-a)/(ta+tb)) if ta > 1e-2 else c-b; m2 = (c-b)+tb*((d-c)/tc-(d-b)/(tb+tc)) if tc > 1e-2 else c-b
        for t in np.linspace(0,1,n,endpoint=False): out.append((2*t**3-3*t*t+1)*b+(t**3-2*t*t+t)*m1+(3*t*t-2*t**3)*c+(t**3-t*t)*m2)
    return np.array(out if closed else [*out,P[-1]])
def thin(P, turn=11, far=.052, tip=.030, keep=()):   # drops points where the line hardly turns; the kicked tips keep more, to bend
    out = [0]; bent_ = 0; run_ = 0; n = len(P)
    for i in range(1,n):
        a,b,c = P[i-1],P[i],P[(i+1)%n]; u,v = b-a,c-b; run_ += np.linalg.norm(u); bent_ += abs(math.degrees(math.atan2(u[0]*v[1]-u[1]*v[0],u@v)))
        if i in keep or bent_ > turn or run_ > (tip if abs(b[1]) > .54 else far): out.append(i); bent_ = run_ = 0
    if np.linalg.norm(P[out[-1]]-P[0]) < .008 and out[-1] not in keep: out.pop()
    return out
def ccw(P): x,z = P.T; return P if (x*np.roll(z,-1)-np.roll(x,-1)*z).sum() > 0 else P[::-1]
def inset(P, d):   # moves a counter-clockwise outline inward
    u = P-np.roll(P,1,0); v = np.roll(P,-1,0)-P; u /= np.linalg.norm(u,axis=1,keepdims=True); v /= np.linalg.norm(v,axis=1,keepdims=True); n = u+v; n /= np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-6); return P+np.stack([-n[:,1],n[:,0]],1)*d/np.maximum((n*u).sum(1),.72)[:,None]
def inside(P, q): x,z = P.T; X,Z = np.roll(x,-1),np.roll(z,-1); c = (z > q[1]) != (Z > q[1]); return bool((c & (q[0] < (X-x)*(q[1]-z)/np.where(Z == z,1e-12,Z-z)+x)).sum()%2)
def away(P, q): a = P; b = np.roll(P,-1,0); d = b-a; t = np.clip(((q-a)*d).sum(1)/np.maximum((d*d).sum(1),1e-12),0,1); return np.linalg.norm(a+d*t[:,None]-q,axis=1).min()
def round_(c, w, h, r, k=3, spin=0):   # a rounded rectangle
    P = np.array([(sx*(w-r)+r*math.cos(a),sz*(h-r)+r*math.sin(a)) for sx,sz,a0 in ((1,1,0),(-1,1,90),(-1,-1,180),(1,-1,270)) for a in np.radians(a0+np.linspace(0,90,k+1))]); s,q = math.sin(spin),math.cos(spin); return P@np.array([[q,s],[-s,q]])+np.array(c)
dot = lambda c, r, n=8: np.array([(c[0]+r*math.cos(a),c[1]+r*math.sin(a)) for a in np.arange(n)*math.tau/n])
def mesh(name, V, F, mats, face, tint=None, up=False, hard=38):   # V is x, height over the bent board, z
    V = np.array(V,float); k = np.ones((len(V),4),'f')
    if tint: k[:,:3] = tint(V)
    W = np.stack([V[:,0],-V[:,2],V[:,1]+bend(V[:,2])],1); me = bpy.data.meshes.new(name); me.from_pydata(W.tolist(),[],[tuple(map(int,f)) for f in F]); used = list(dict.fromkeys(mats))
    for m in used: me.materials.append(MAT[m])
    me.color_attributes.new('tint','FLOAT_COLOR','POINT').data.foreach_set('color',k.ravel()); me.polygons.foreach_set('material_index',[used.index(m) for m in face])
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.remove_doubles(b,verts=b.verts,dist=2e-5); bmesh.ops.dissolve_degenerate(b,edges=b.edges,dist=1e-6); bmesh.ops.recalc_face_normals(b,faces=b.faces)
    if up and max(b.faces,key=lambda f: f.calc_center_median().z*1e-3+abs(f.normal.z)*f.calc_area()).normal.z*up < 0: bmesh.ops.reverse_faces(b,faces=b.faces)
    b.to_mesh(me); b.free(); me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(hard)); o = bpy.data.objects.new(name,me); SC.collection.objects.link(o); return o
def fill(P, h, mat, grid=0, inlay=(), rim=()):   # a flat face inside an outline, cut around any inlays: [(outline, material)]. rim: rows of points this far in, to carry a painted edge
    pts = [*P]; loops = [list(range(len(P)))]
    for q,_ in inlay: loops.append(list(range(len(pts),len(pts)+len(q)))); pts += [*ccw(np.array(q))]
    for d in rim:
        last = None
        for q in inset(P,d):
            if inside(P,q) and away(P,q) > d*.96 and (last is None or np.linalg.norm(q-last) > .03+d*.5): pts.append(q); last = q
    x0,z0 = P.min(0); x1,z1 = P.max(0); rows = [z for z in (np.arange(z0+.02,z1,.05) if grid else []) if grid == 2 or abs(z) > .54]
    for z in rows:
        for x in np.arange(x0,x1,.05)+.025:
            q = np.array([x,z])
            if inside(P,q) and away(P,q) > (max(rim)+.02 if rim else .017) and not any(inside(np.array(i),q) or away(np.array(i),q) < .008 for i,_ in inlay): pts.append(q)
    v,_,f,*_ = delaunay_2d_cdt([Vector(map(float,p)) for p in pts],[],loops,1,1e-6); v = np.array(v)
    return [(p[0],h,p[1]) for p in v],f,[next((m for q,m in inlay if inside(np.array(q),v[list(t)].mean(0))),mat) for t in f]
def slab(name, P, rings, top, grid=0, inlay=(), floor=None, tint=None, rim=()):   # rings: (inset, height, material of the wall leading up to it)
    P = ccw(np.array(P,float)); n = len(P); V,F,M = [],[],[]
    for r,(d,h,m) in enumerate(rings):
        Q = inset(P,d) if d else P; V += [(x,h,z) for x,z in Q]
        if r: F += [((r-1)*n+i,(r-1)*n+(i+1)%n,r*n+(i+1)%n,r*n+i) for i in range(n)]; M += [m]*n
    for mat,(d,h,_),g,i,e in ((floor,rings[0],1 if grid else 0,(),()),(top,rings[-1],grid,inlay,rim)):
        if mat: v,f,m = fill(inset(P,d) if d else P,h,mat,g,i,e); k = len(V); V += v; F += [tuple(j+k for j in t) for t in f]; M += m
    return mesh(name,V,F,M,M,tint,1 if top else -1)
def tube(name, paths, mat, sides=4):   # paths: [[(x, h, z, radius), ...], ...]
    V,F = [],[]
    for P in paths:
        P = np.array(P,float); C = P[:,:3]; T = np.gradient(C,axis=0); T /= np.linalg.norm(T,axis=1,keepdims=True); S = np.cross(T,[0,1,0]); S /= np.maximum(np.linalg.norm(S,axis=1,keepdims=True),1e-6); U = np.cross(S,T); o = len(V)
        for i in range(len(P)): V += [C[i]+(S[i]*math.cos(a)+U[i]*math.sin(a))*P[i,3] for a in np.arange(sides)*math.tau/sides+math.pi/2]
        F += [(o+i*sides+j,o+i*sides+(j+1)%sides,o+(i+1)*sides+(j+1)%sides,o+(i+1)*sides+j) for i in range(len(P)-1) for j in range(sides)]+[tuple(o+j for j in range(sides)),tuple(o+(len(P)-1)*sides+j for j in range(sides))]
    return mesh(name,V,F,[mat]*len(F),[mat]*len(F),hard=60)

# ---------- the electric guitar ----------
def guitar():
    red = lin('#cf2430')
    material('lacquer',red*.80,.22,Coat_Weight=1,Coat_Roughness=.04); material('black',lin('#1d1b26'),.24,Coat_Weight=.6,Coat_Roughness=.08); material('chrome',(.74,.75,.79),.16,Metallic=1); material('cream',lin('#f8f4ea')*.92,.32,Coat_Weight=.4)
    material('maple',lin('#dba461'),.34,(75,4,.30),Coat_Weight=.5,Coat_Roughness=.12); material('rosewood',lin('#5a3221'),.5,(120,5,.45)); material('gold',(.90,.58,.16),.22,Metallic=1)
    # The outline, from the crown of the headstock down the treble side, round the tail, and back up the bass side.
    J,K = (.0735,-.085),(-.0735,-.110)   # where the neck meets the body on each side
    treble = [(0,-.800),(.034,-.794),(.070,-.788),(.092,-.764),(.089,-.715),(.079,-.660),(.0675,-.615),(.0665,-.570),(.0700,-.32),J]
    horn = [(.084,-.052),(.102,-.050),(.120,-.080),(.140,-.128),(.163,-.140),(.184,-.112),(.200,-.045),(.196,.030),(.175,.115),(.1635,.195),(.170,.280),(.195,.370),(.223,.465),(.236,.560),(.226,.660),(.184,.742),(.105,.789),(0,.800)]
    lower = [(-.105,.789),(-.184,.742),(-.227,.660),(-.236,.560),(-.223,.465),(-.194,.370),(-.168,.275),(-.1625,.185),(-.178,.095),(-.201,.000),(-.208,-.085),(-.190,-.168),(-.164,-.203),(-.140,-.190),(-.122,-.130),(-.104,-.080),(-.085,-.076)]
    bass = [K,(-.0700,-.32),(-.0665,-.570),(-.0675,-.615),(-.079,-.660),(-.089,-.715),(-.092,-.764),(-.070,-.788),(-.034,-.794)]
    pts = [*treble,*horn,*lower,*bass]; line = curve(pts,n=16); j,k = (len(treble)-1)*16,(len(treble)+len(horn)+len(lower))*16; keep = thin(line,keep=(j,k)); OUT = line[keep]; a,b = keep.index(j),keep.index(k)
    BODY = OUT[a:b+1]; NECK = np.vstack([OUT[b:],OUT[:a+1],[(.070,-.03),(-.070,-.03)]]); whole = ccw(OUT); half = lambda z: np.interp(z,[-.615,-.10],[.0665,.0730])

    # The snowboard underneath: a black base with a steel edge all the way round.
    slab('Base',OUT,[(.0045,.0150,None),(0,.0156,'chrome'),(0,.0208,'chrome')],None,1,floor='black')
    def burst(V): d = np.array([away(whole,np.array([x,z])) for x,_,z in V]); t = step(-.012,.085,d)[:,None]; return mix(np.array([.20,.10,.14]),np.array([1.12,1.05,1.0]),t)   # dark cherry at the rim, bright red in the middle
    slab('Body',BODY,[(.0016,.0208,None),(0,.0400,'lacquer'),(0,.0446,'cream'),(.0022,.0482,'lacquer'),(.0065,.0503,'lacquer'),(.0125,.0510,'lacquer')],'lacquer',2,tint=burst,rim=(.022,.052))
    cream_white('Body')
    slab('Neck',NECK,[(.0016,.0208,None),(0,.0445,'maple'),(.0030,.0475,'maple')],'maple',1)

    # Fingerboard, with mountain peaks set flush in the wood, then the nut and frets at their true spacing.
    NUT,BRIDGE = -.612,.408; fret = lambda n: NUT+(BRIDGE-NUT)*(1-2**(-n/12)); END = fret(15)+.016
    peaks = []
    for n in (3,5,7,9,12,15):
        z0,z1 = fret(n-1)+.009,fret(n)-.009
        for x,w in ([(-.027,.019),(.027,.019)] if n == 12 else [(0,.038)]): peaks.append(([(x-w,z1),(x-w*.25,z0),(x+w*.08,mix(z0,z1,.36)),(x+w*.38,mix(z0,z1,.16)),(x+w,z1)],'cream'))
    zs = [NUT,-.59,-.57,-.55,-.4,-.2,END]; board = [(half(z)-.002,z) for z in zs]+[(-half(z)+.002,z) for z in zs[::-1]]
    slab('Fingerboard',board,[(0,.0470,None),(0,.0520,'rosewood'),(.0030,.0540,'rosewood')],'rosewood',0,peaks)
    slab('Nut',[(-.066,NUT-.007),(.066,NUT-.007),(.066,NUT+.002),(-.066,NUT+.002)],[(0,.047,None),(0,.0580,'cream'),(.0015,.0592,'cream')],'cream')
    V,F = [],[]
    for n in range(1,16):
        z,w = fret(n),half(fret(n))-.0035; h = .0549 if -.31 < z < -.10 else .0560; o = len(V); V += [(x,y,z+d) for x in (-w,w) for d,y in ((-.0042,.0536),(-.0020,h),(.0020,h),(.0042,.0536))]; F += [(o+i,o+i+1,o+i+5,o+i+4) for i in range(3)]+[(o,o+1,o+2,o+3),(o+4,o+5,o+6,o+7)]
    mesh('Frets',V,F,['chrome']*len(F),['chrome']*len(F),hard=70)

    # Headstock: a black face with a gold peak, and six tuners.
    HEAD = [p for p in NECK if p[1] < NUT-.012]; HEAD = np.array(HEAD+[(.0655,NUT-.007),(-.0655,NUT-.007)])
    slab('Headstock face',HEAD,[(.0035,.0468,None),(.0035,.0510,'black'),(.0055,.0522,'black')],'black',1,[([(-.034,-.748),(-.012,-.782),(-.001,-.766),(.010,-.776),(.034,-.748)],'gold')])
    POST = [(s*.052,z) for s in (-1,1) for z in (-.652,-.690,-.728)]
    for i,(x,z) in enumerate(POST):
        s = math.copysign(1,x); e = np.interp(z,[-.750,-.705,-.655],[.092,.088,.078]); slab(f'Post {i}',dot((x,z),.0118,9),[(0,.0518,None),(.0004,.0541,'chrome'),(.0045,.0546,'chrome'),(.0052,.0626,'chrome')],'chrome')
        X = np.linspace(-1,1,4); tube(f'Tuner {i}',[[(s*(e-.004),.0360,z,.0036),(s*(e+.010),.0360,z,.0036)]],'chrome',5); V,F = [],[]
        for q,u in enumerate(X*.93): r = math.sqrt(1-u*u)**.6; V += [(s*(e+.0175)+.0115*u,.0360+.0070*r*math.sin(a),z+.0145*r*math.cos(a)) for a in np.arange(8)*math.tau/8]
        F = [(q*8+c,q*8+(c+1)%8,q*8+8+(c+1)%8,q*8+8+c) for q in range(3) for c in range(8)]+[tuple(range(8)),tuple(range(24,32))]; mesh(f'Tuner button {i}',V,F,['cream']*len(F),['cream']*len(F),hard=70)

    # Scratchplate: cream with a black edge, screwed down.
    plate = [(-.088,.004),(-.096,.060),(-.088,.140),(-.086,.250),(-.092,.340),(-.080,.374),(0,.378),(.082,.380),(.100,.420),(.112,.490),(.124,.560),(.136,.630),(.166,.664),(.200,.644),(.209,.580),(.200,.500),(.178,.410),(.148,.320),(.136,.230),(.138,.170),(.156,.095),(.174,.020),(.176,-.050),(.160,-.104),(.142,-.090),(.124,-.040),(.100,-.012),(.078,.000),(0,.002)]
    PLATE = curve(plate,n=8); PLATE = PLATE[thin(PLATE,15,.08)]; screws = [(-.082,.025),(-.077,.350),(.158,-.078),(.162,.050),(.096,.394),(.190,.470),(.152,.644)]
    slab('Scratchplate',PLATE,[(0,.0506,None),(0,.0516,'black'),(.0018,.0528,'black')],'cream',1,[(dot(s,.0044,7),'chrome') for s in screws])

    # Pickups: a slim one by the neck, and a black-and-cream pair by the bridge. Both clear the back boot.
    at = lambda i,z: (i-2.5)*mix(.0200,.0236,(z-NUT)/(BRIDGE-NUT)); poles = lambda z: [(dot((at(i,z),z),.0052,6),'chrome') for i in range(6)]
    slab('Neck pickup',round_((0,.056),.075,.0195,.0185,3),[(0,.0524,None),(0,.0558,'black'),(.0016,.0570,'black')],'black',0,poles(.056))
    slab('Pickup frame',round_((0,.321),.079,.0345,.007,2),[(0,.0524,None),(0,.0540,'chrome'),(.0012,.0548,'chrome')],'chrome')
    for z,m in ((.3055,'black'),(.3365,'cream')): slab(f'Coil {m}',round_((0,z),.073,.0145,.013,2),[(0,.0545,None),(0,.0572,m),(.0014,.0584,m)],m,0,poles(z))

    # Bridge: a chrome plate with a saddle for every string.
    slab('Bridge',round_((0,.416),.080,.0290,.006,2),[(0,.0506,None),(0,.0550,'chrome'),(.0016,.0566,'chrome')],'chrome',0,[(dot((at(i,.436)*1.0,.4345),.0036,6),'black') for i in range(6)])
    for i in range(6): slab(f'Saddle {i}',round_((at(i,.408),.408),.0098,.0125,.002,1),[(0,.0560,None),(0,.0612,'chrome'),(.0020,.0630,'chrome')],'chrome')

    # Strings run level with the deck under each boot, and lift clear of the wood everywhere else.
    rise = [(-.612,.0600),(-.36,.0590),(-.305,.0533),(-.105,.0533),(-.060,.0592),(.082,.0592),(.122,.0533),(.276,.0533),(.300,.0602),(.408,.0640)]; paths = []
    for i in range(6):
        q = i if i < 3 else 5-i; s = -1 if i < 3 else 1; post = POST[(0 if i < 3 else 3)+q]; r = mix(.0021,.0014,i/5); P = [(post[0]-s*.0062,.0585,post[1],r)]
        for z in (NUT,-.58,-.55,-.36,-.305,-.105,-.060,.082,.122,.276,.300,.408): h = next(mix(a[1],b[1],float(step(a[0],b[0],z))) for a,b in zip(rise[:-1],rise[1:]) if z <= b[0]); P.append((at(i,z),min(h,.0549-r) if -.31 < z < -.10 or .12 < z < .28 else h,z,r))
        P.append((at(i,.4345),.0555,.4345,r)); paths.append(P)
    tube('Strings',paths,'chrome',3)

    # Three gold speed knobs, a pickup switch and the jack.
    for i,(x,z) in enumerate(((.150,.462),(.166,.535),(.172,.606))): slab(f'Knob {i}',dot((x,z),.0205,16),[(0,.0524,None),(.0008,.0560,'gold'),(.0040,.0675,'gold'),(.0062,.0692,'gold')],'gold',0,[([(x-.0016,z-.013),(x+.0016,z-.013),(x+.0016,z-.003),(x-.0016,z-.003)],'black')])
    slab('Switch ring',dot((.140,.388),.0100,10),[(0,.0524,None),(0,.0548,'chrome'),(.0035,.0560,'chrome')],'chrome'); tube('Switch',[[(.140,.055,.388,.0026),(.144,.066,.383,.0026)]],'chrome',5); tube('Switch tip',[[(.1435,.0645,.3836,.0036),(.1455,.0700,.3811,.0052),(.1470,.0740,.3792,.0040)]],'cream',7)
    slab('Jack',round_((.078,.640),.0165,.0330,.0163,4,.30),[(0,.0506,None),(0,.0524,'chrome'),(.0030,.0536,'chrome')],'chrome',1,[(dot((.078,.640),.0072,8),'black')])
def cream_white(name):   # the red burst is painted on the lacquer only: give the cream binding its own corners, untinted
    me = bpy.data.objects[name].data; b = bmesh.new(); b.from_mesh(me); i = [m.name for m in me.materials].index('cream'); bmesh.ops.split(b,geom=[f for f in b.faces if f.material_index == i]); L = b.verts.layers.float_color['tint']
    for f in b.faces:
        if f.material_index == i:
            for v in f.verts: v[L] = (1,1,1,1)
    b.to_mesh(me); b.free()
BOARDS['guitar'] = guitar

if not ARGS or ARGS[0] not in BOARDS: sys.exit(f'Name one board: {", ".join(BOARDS)}')
BOARDS[ARGS[0]](); PARTS = list(SC.collection.objects)

# ---------- checks ----------
def points(o): P = np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co',P); P = P.reshape(-1,3); return np.stack([P[:,0],P[:,2],-P[:,1]],1)
every = np.vstack([points(o) for o in PARTS]); tris = {o.name:sum(len(f.vertices)-2 for f in o.data.polygons) for o in PARTS}
print('BOARD',ARGS[0],sum(tris.values()),'triangles',len({m.name for o in PARTS for m in o.data.materials}),'materials'); print('  largest',dict(sorted(tris.items(),key=lambda t: -t[1])[:9])); print('  low',every.min(0).round(4),'high',every.max(0).round(4))
for x0,x1,z0,z1 in BOOTS:
    top = 0
    for o in PARTS:   # clip every triangle to the boot area, so long ones that only cross it count too
        b = bmesh.new(); b.from_mesh(o.data)
        for co,no in (((x0,0,0),(-1,0,0)),((x1,0,0),(1,0,0)),((0,-z0,0),(0,1,0)),((0,-z1,0),(0,-1,0))): bmesh.ops.bisect_plane(b,geom=[*b.verts,*b.edges,*b.faces],plane_co=co,plane_no=no,clear_outer=True)
        top = max([top,*(v.co.z for v in b.verts)]); b.free()
    print('  highest under a boot',round(top,4),'OK' if top <= .05501 else 'TOO HIGH')

# ---------- for the game ----------
if ARGS[1:] == ['pack']:   # merged by material, in the format readYeti() reads, with no fur. The part holding the base goes first: it is the deck.
    import base64, json
    groups = {}
    for o in PARTS:
        me = o.data; me.calc_loop_triangles(); P = points(o); N = np.empty(len(me.loops)*3); me.corner_normals.foreach_get('vector',N); N = N.reshape(-1,3); N = np.stack([N[:,0],N[:,2],-N[:,1]],1); C = np.empty(len(P)*4); me.color_attributes['tint'].data.foreach_get('color',C); C = C.reshape(-1,4)[:,:3]
        for t in me.loop_triangles:
            g = groups.setdefault(me.materials[t.material_index].name,{'at':{},'v':[],'i':[]})
            for v,l in zip(t.vertices,t.loops):
                key = (o.name,v,*np.round(N[l],2)); k = g['at'].get(key)
                if k is None: k = g['at'][key] = len(g['v']); g['v'].append((*P[v],*N[l],*C[v]))
                g['i'].append(k)
    u16 = lambda a: np.asarray(a).astype('<u2').tobytes(); raw = b''; parts = []; total = 0
    for mat in sorted(groups,key=lambda m: m != 'black'):
        g = groups[mat]; v = np.array(g['v']); lo,hi = v[:,:3].min(0),v[:,:3].max(0)+1e-6; total += len(g['i'])//3
        c = u16(np.round((v[:,:3]-lo)/(hi-lo)*65535))+u16(g['i'])+np.round(np.clip(v[:,3:6],-1,1)*127).astype('i1').tobytes()+np.round(np.clip(v[:,6:9]**(1/2.2)/1.4,0,1)*255).astype('u1').tobytes()   # the game mixes color as it is shown
        raw += c+b'\0'*(len(c)%2); parts.append({'on':'board' if parts else 'deck','mat':mat,'v':len(v),'i':len(g['i']),'lo':lo.round(6).tolist(),'hi':hi.round(6).tolist()})
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','web','skins',f'board-{ARGS[0]}.js')
    with open(path,'w') as f: f.write(f"// Made by blender/boards.py. Do not edit by hand.\n(window.GlacierSkins = window.GlacierSkins || {{}})['board-{ARGS[0]}'] = "+json.dumps({'parts':parts,'locks':[]},separators=(',',':'))[:-1]+',"data":"'+base64.b64encode(raw).decode()+'"};\n')
    print('PACKED',os.path.basename(path),total,'triangles',os.path.getsize(path)//1024,'KB',[p['mat'] for p in parts]); sys.exit(0)

# ---------- the set ----------
material('snow',(.84,.89,.97),.6,Subsurface_Weight=.2,Subsurface_Scale=.05); n = 70; X,Z = np.meshgrid(np.linspace(-5,5,n),np.linspace(-5,5,n),indexing='ij'); i = np.arange(n*n).reshape(n,n); me = bpy.data.meshes.new('Snow'); Y = .012*np.sin(X*3.1+Z*1.3)*np.cos(Z*2.3)-.004
me.from_pydata(np.stack([X,Z,Y],-1).reshape(-1,3).tolist(),[],np.stack([i[:-1,:-1],i[1:,:-1],i[1:,1:],i[:-1,1:]],-1).reshape(-1,4).tolist()); me.materials.append(MAT['snow']); me.color_attributes.new('tint','FLOAT_COLOR','POINT').data.foreach_set('color',np.ones(n*n*4,'f')); me.shade_smooth(); SC.collection.objects.link(bpy.data.objects.new('Snow',me))
w = bpy.data.worlds.new('Sky'); SC.world = w; w.use_nodes = True; t = w.node_tree; bg = t.nodes['Background']; gc = t.nodes.new('ShaderNodeTexCoord'); sp = t.nodes.new('ShaderNodeSeparateXYZ'); rp = t.nodes.new('ShaderNodeValToRGB'); e = rp.color_ramp.elements; e[0].color = (.62,.74,.90,1); e[1].position = .7; e[1].color = (.36,.47,.66,1); t.links.new(gc.outputs['Generated'],sp.inputs[0]); t.links.new(sp.outputs[2],rp.inputs[0]); t.links.new(rp.outputs[0],bg.inputs[0]); bg.inputs[1].default_value = .5
def light(name, kind, power, color, pos, to, size): d = bpy.data.lights.new(name,kind); d.energy = power; d.color = color; o = bpy.data.objects.new(name,d); SC.collection.objects.link(o); o.location = pos; o.rotation_euler = (Vector(to)-Vector(pos)).to_track_quat('-Z','Y').to_euler(); setattr(d,'angle' if kind == 'SUN' else 'size',size)
light('Sun','SUN',3.0,(1,.90,.76),(-4,-3,4),(0,0,0),.05); light('Soft','AREA',22,(.92,.95,1),(1.8,-1.6,2.0),(0,0,0),1.6); light('Rim','AREA',20,(.80,.90,1),(.6,2.6,1.6),(0,0,0),1.4)
VIEW = {'three':((.01,-.02,.03),(.60,-.62,.80),2.95,(960,720)),'body':((.01,-.36,.05),(.46,-.62,.66),1.55,(960,720)),'top':((0,0,.03),(0,-.001,1),4.2,(480,960)),'head':((0,.62,.06),(.55,.25,.60),1.15,(720,540))}   # what to look at, from which way, how far
cam = bpy.data.objects.new('Camera',bpy.data.cameras.new('Camera')); SC.collection.objects.link(cam); SC.camera = cam; cam.data.lens = 70; SCALE = float(os.environ.get('SCALE','1'))
def look(v): c,k,d,s = VIEW[v]; k = Vector(k).normalized(); cam.location = Vector(c)+k*d; cam.rotation_euler = (-k).to_track_quat('-Z','Y').to_euler(); SC.render.resolution_x,SC.render.resolution_y = [int(q*SCALE) for q in s]
SC.render.engine = 'CYCLES'; SC.cycles.samples = int(os.environ.get('SAMPLES','160')); SC.cycles.use_denoising = os.environ.get('DENOISE','0') == '1'; SC.cycles.denoiser = 'OPENIMAGEDENOISE'; SC.view_settings.view_transform = 'AgX'; SC.view_settings.look = 'AgX - Medium High Contrast'; SC.view_settings.exposure = -.1
if os.environ.get('GPU','1') == '1':
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices(); [setattr(d,'use',d.type == 'METAL') for d in p.devices]; SC.cycles.device = 'GPU'
for v in ARGS[2:]: look(v); SC.render.filepath = os.path.abspath(f'{ARGS[1]}{v}.png'); bpy.ops.render.render(write_still=True)
