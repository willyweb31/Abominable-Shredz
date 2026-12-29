# Builds the yeti and saves him in blender/Yeti.blend, with a small set to photograph him on.
#   /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python blender/yeti.py [-- out-prefix view ... acc=pom eyes=#c2483a fur=#d7e4ee hide=#3e4458]
#   ... --python blender/yeti.py -- pack [acc=pom]     writes web/yeti.js, or web/skins/yeti-pom.js for one piece of headwear
# He is measured in the game's own space (x across, y up, z the way he faces), on the same joints as buildYeti() in
# web/index.html, so the game's poses fit him. Skin, hands and feet are sculpted from blended shapes; the coat is real strands.
import bpy, math, os, sys
import numpy as np
import openvdb
from mathutils import Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__)); ARGS = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
bpy.ops.wm.read_factory_settings(use_empty=True); SC = bpy.context.scene; R = np.random.default_rng(41)
LOOK = {'acc':'none','fur':'#f7f3ee','hide':'#5a6378','eyes':'#e0a030',**dict(a.split('=') for a in ARGS if '=' in a)}; ARGS = [a for a in ARGS if '=' not in a]; PACK = 'pack' in ARGS   # the game's starting look
FUR,HIDE,EYES = LOOK['fur'],LOOK['hide'],LOOK['eyes']
def lin(h): c = np.array([int(h[i:i+2],16)/255 for i in (1,3,5)]); return np.where(c <= .04045,c/12.92,((c+.055)/1.055)**2.4)
step = lambda a,b,x: (lambda t: t*t*(3-2*t))(np.clip((np.asarray(x,float)-a)/(b-a),0,1))
mix = lambda a,b,t: a+(b-a)*t
unit = lambda v: v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-9)
world = lambda P: np.stack([P[...,0],-P[...,2],P[...,1]],-1)   # the game is y up, Blender z up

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
cut = lambda s,k=.01: ('cut',k,s[2]); keep = lambda s,k=.01: ('keep',k,s[2]); above = lambda y: ('',0,lambda X: y-X[...,1])
def run(pts, r, k, r2=None): return [cap(a,b,mix(r,r2 if r2 is not None else r,i/(len(pts)-1)),mix(r,r2 if r2 is not None else r,(i+1)/(len(pts)-1)),k) for i,(a,b) in enumerate(zip(pts[:-1],pts[1:]))]
def bent(s, c): return (s[0],s[1],lambda X: s[2](X-np.stack([0*X[...,0],c*X[...,0]**2,0*X[...,0]],-1)))   # curls the ends up, into a smile
def field(shapes, X):
    d = np.full(X.shape[:-1],1e3)
    for op,k,f in shapes: e = f(X); h = np.maximum(k-np.abs(d-(-e if op == 'cut' else e)),0)/k; d = np.minimum(d,e)-h*h*k*.25 if op == 'add' else np.maximum(d,-e if op == 'cut' else e)+h*h*k*.25
    return d
MAT = {}
def sculpt(name, shapes, lo, hi, mat, cell, into=lambda P: P, fold=None, tint=None, smooth=2):
    n = [int((b-a)/cell)+1 for a,b in zip(lo,hi)]; G = np.stack(np.meshgrid(*[a+np.arange(k)*cell for a,k in zip(lo,n)],indexing='ij'),-1).astype('f'); d = field(shapes,G)
    if fold: d = d+fold(G)
    g = openvdb.FloatGrid(1.0); g.copyFromArray(np.clip(d/cell,-9,9).astype('f')); V,Q = g.convertToQuads(0.0); V = np.array(V)*cell+np.array(lo)
    E = np.vstack([Q[:,[0,1]],Q[:,[1,2]],Q[:,[2,3]],Q[:,[3,0]]]); deg = np.maximum(np.bincount(E.ravel(),minlength=len(V)),1)[:,None]
    for _ in range(smooth): S = np.zeros_like(V); np.add.at(S,E[:,0],V[E[:,1]]); np.add.at(S,E[:,1],V[E[:,0]]); V = mix(V,S/deg,.45)
    return mesh(name,into(V),Q,mat,None if tint is None else tint(V))
def mesh(name, V, F, mat, tint=None):
    me = bpy.data.meshes.new(name); W = world(np.asarray(V,float)); me.from_pydata(W.tolist(),[],np.asarray(F).tolist() if not isinstance(F,list) else F); me.materials.append(MAT[mat])
    import bmesh; b = bmesh.new(); b.from_mesh(me); bmesh.ops.recalc_face_normals(b,faces=b.faces); b.to_mesh(me); b.free(); me.shade_smooth()
    if tint is not None:
        c = np.ones((len(V),4)); t = np.asarray(tint,float); c[:,:3] = t[:,None] if t.ndim == 1 else t; me.color_attributes.new('tint','FLOAT_COLOR','POINT').data.foreach_set('color',c.ravel())
    o = bpy.data.objects.new(name,me); SC.collection.objects.link(o); return o

# ---------- materials ----------
def material(name, color, rough, tinted=True, **more):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough; b.inputs['Base Color'].default_value = (*color,1)
    for k,v in more.items(): b.inputs[k.replace('_',' ')].default_value = v
    MAT[name] = m
    if tinted: a = t.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'tint'; x = t.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; x.inputs[7].default_value = (*color,1); t.links.new(a.outputs[0],x.inputs[6]); t.links.new(x.outputs[2],b.inputs['Base Color']); m['mix'] = x.name
    return m,t,b
def leathery(name, color, rough, pore, depth):   # ape skin: a fine net of creases over softer, uneven folds
    m,t,b = material(name,color,rough,Subsurface_Weight=.12,Subsurface_Scale=.02,Coat_Weight=.03,Coat_Roughness=.4); b.inputs['Subsurface Radius'].default_value = (1,.45,.35); N = t.nodes.new; g = N('ShaderNodeTexCoord')
    w = N('ShaderNodeTexNoise'); w.inputs['Scale'].default_value = pore*.35; w.inputs['Detail'].default_value = 4; t.links.new(g.outputs['Object'],w.inputs['Vector'])
    v = N('ShaderNodeTexVoronoi'); v.feature = 'DISTANCE_TO_EDGE'; v.inputs['Scale'].default_value = pore; t.links.new(g.outputs['Object'],v.inputs['Vector']); r = N('ShaderNodeValToRGB'); r.color_ramp.elements[1].position = .16; t.links.new(v.outputs['Distance'],r.inputs[0])
    b1 = N('ShaderNodeBump'); b1.inputs['Strength'].default_value = depth; b1.inputs['Distance'].default_value = .004; t.links.new(r.outputs[0],b1.inputs['Height']); b2 = N('ShaderNodeBump'); b2.inputs['Strength'].default_value = .5; b2.inputs['Distance'].default_value = .012; t.links.new(w.outputs[0],b2.inputs['Height']); t.links.new(b1.outputs[0],b2.inputs['Normal']); t.links.new(b2.outputs[0],b.inputs['Normal'])
    # Color drifts a little from patch to patch.
    p = N('ShaderNodeTexNoise'); p.inputs['Scale'].default_value = 5; p.inputs['Detail'].default_value = 6; t.links.new(g.outputs['Object'],p.inputs['Vector']); q = N('ShaderNodeMapRange'); q.inputs[1].default_value = .3; q.inputs[2].default_value = .7; q.inputs[3].default_value = .78; q.inputs[4].default_value = 1.2; t.links.new(p.outputs[0],q.inputs[0])
    x = N('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; t.links.new(t.nodes[m['mix']].outputs[2],x.inputs[6]); t.links.new(q.outputs[0],x.inputs[7]); t.links.new(x.outputs[2],b.inputs['Base Color'])
skin = lin(HIDE)*.74   # the lights here are brighter than the game's
leathery('face',skin,.56,95,.30); leathery('hide',skin*.86,.6,85,.24); material('pelt',lin(FUR)*.62,.9); material('teeth',(.86,.78,.62),.22,Subsurface_Weight=.2,Subsurface_Scale=.01,Coat_Weight=.5); material('claw',(.60,.45,.27),.34,Coat_Weight=.3)
material('gum',(.42,.13,.14),.28,False,Coat_Weight=.6); material('mouth',(.05,.012,.014),.5,False); material('tongue',(.50,.15,.17),.34,False,Subsurface_Weight=.25,Subsurface_Scale=.02,Coat_Weight=.4); material('eye',(1,1,1),.12,True,Coat_Weight=1,Coat_Roughness=.02)
def furry(name, color, root=(.62,.56,.50)):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); o = t.nodes.new('ShaderNodeOutputMaterial'); h = t.nodes.new('ShaderNodeBsdfHairPrincipled'); h.inputs['Roughness'].default_value = .34; h.inputs['Radial Roughness'].default_value = .55; h.inputs['Random Roughness'].default_value = .3
    a = t.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'tone'; i = t.nodes.new('ShaderNodeHairInfo'); r = t.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].color = (*(color*np.array(root)),1); r.color_ramp.elements[1].color = (*np.minimum(color*1.02,.97),1); r.color_ramp.elements[1].position = .55   # warmer and darker at the root
    x = t.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; t.links.new(i.outputs['Intercept'],r.inputs[0]); t.links.new(r.outputs[0],x.inputs[6]); t.links.new(a.outputs['Color'],x.inputs[7]); t.links.new(x.outputs[2],h.inputs['Color']); t.links.new(h.outputs[0],o.inputs[0]); MAT[name] = m
furry('fur',lin(FUR)); furry('down',skin*1.6)

# ---------- head ----------
HEAD,JAW = np.array([0,2.715,.63]),np.array([0,-.13,.2]); at_head = lambda P: P+HEAD
OPEN = 0 if PACK else .075   # how far the jaw hangs in the pictures, in radians
def at_jaw(P): o = P-JAW; c,s = math.cos(OPEN),math.sin(OPEN); return np.stack([o[...,0],o[...,1]*c-o[...,2]*s,o[...,1]*s+o[...,2]*c],-1)+JAW+HEAD
SMILE = 2.25; arc = lambda y,z,w,n=13,b=2.7: [[x,y+SMILE*x*x,z-b*x*x] for x in np.linspace(-w,w,n)]   # follows the bend of the lips
two = lambda f: [s for q in (-1,1) for s in f(q)]
EYE = lambda q: np.array([q*.142,.040,.492]); BALL = .084
def opening(q):   # an open, slightly upturned almond, taller on top: the friendly part
    c = EYE(q)
    def f(X): x = (X[...,0]-c[0])*q; y = X[...,1]-c[1]+.003-.06*x-.9*x*x; u = np.hypot(x/.081,np.where(y > 0,y/.0450,y/.0385)); return np.maximum((u-1)*.042,c[2]+.02-X[...,2])
    return ('cut',.007,f)
def face_folds(X):
    x,y,z = X[...,0],X[...,1],X[...,2]; a = np.abs(x); front = step(.36,.5,z)
    brow = .0042*np.sin(y*120+6*np.cos(x*9))*step(.18,.235,y)*step(.36,.30,y)*step(.24,.12,a)                      # raised forehead lines
    muzz = .0022*np.sin(np.arctan2(x,.25)*62+y*25)*step(.07,.12,a)*step(-.075,-.11,y)*step(-.2,-.15,y)
    r = np.hypot(a-.142,(y-.040)*1.15); lids = .0026*np.sin(r*330)*step(.088,.1,r)*step(.148,.118,r)*step(.05,-.02,y-.02)   # soft creases under the eyes
    side = .0030*np.sin((y+.35*a)*85)*step(.21,.27,a)*step(.12,.02,y)
    return (brow+muzz+lids+side)*front
def face_tint(V):
    x,y,z = V.T; a = np.abs(x); mask = step(.05,.2,y)*.46; eye = np.exp(-(((a-.142)/.105)**4+((y-.045)/.085)**4))*.34; muzzle = np.exp(-((x/.24)**2+((y+.14)/.1)**2))*.46; nose = np.exp(-((x/.105)**4+((y+.048)/.056)**4))*(z > .57)*.74; cheek = np.exp(-(((a-.235)/.075)**2+((y+.05)/.065)**2))*.22
    k = np.maximum(1-mask-eye*(1-.5*mask),.30)+muzzle+cheek; k = k*(1-nose); lip = np.exp(-((y+.187-SMILE*x*x)/.017)**2)*(z > .5)*(a < .21); c = np.stack([k,k,k],1); c *= 1+np.outer(cheek,[.35,-.02,-.05]); return mix(c,c*[1.12,.70,.70],lip[:,None]*.8)
face = [ell([0,.05,.27],[.372,.395,.27],.06),ell([0,-.115,.44],[.255,.135,.195],.09)]
face += two(lambda q: run([[q*.262,.105,.455],[q*.205,.158,.505],[q*.125,.176,.545],[q*.045,.160,.558]],.043,.045,.047))                              # brows, arched and lifted
face += two(lambda q: [ell([q*.236,-.058,.452],[.102,.080,.084],.065),ell([q*.098,-.122,.578],[.115,.066,.072],.045),cap([q*.034,.10,.555],[q*.026,-.01,.602],.030,.042,.05)])   # cheeks, muzzle, bridge
face += [ell([0,-.040,.634],[.098,.054,.058],.028),*two(lambda q: [ell([q*.076,-.054,.614],[.044,.039,.042],.020)])]
face += two(lambda q: [cut(ell([q*.142,.036,.61],[.090,.064,.070]),.045),ell(EYE(q),[BALL+.0135]*3,.022),cut(ell([q*.045,-.064,.676],[.0235,.0165,.036],0,(.35,q*.25,q*.35)),.012)])
face += two(lambda q: [cut(run([[q*.098,-.030,.640],[q*.165,-.075,.612],[q*.222,-.135,.545]],.0045,.02)[i],.026) for i in (0,)])                     # smile lines
face += [cut(cap([0,-.085,.672],[0,-.165,.662],.005),.018),cut(bent(ell([0,-.288,.5],[.212,.105,.24]),SMILE),.022),*run(arc(-.186,.642,.196),.0165,.018)]   # philtrum, mouth, upper lip
face += two(lambda q: [ell([q*.208,-.112,.520],[.036,.034,.040],.035),cut(ell(EYE(q),[BALL]*3),.003),opening(q)])
F_OBJ = sculpt('Face',face,[-.44,-.36,-.02],[.44,.48,.74],'face',.0068,at_head,face_folds,face_tint)
jaw = [ell([0,-.315,.44],[.212,.085,.2],.05),ell([0,-.322,.580],[.128,.066,.072],.06),*two(lambda q: [cap([q*.205,-.20,.30],[q*.160,-.285,.45],.060,.052,.06)]),cut(bent(ell([0,-.205,.44],[.158,.080,.19]),SMILE*.8),.025),*run([[x,-.246+SMILE*.92*x*x,.628-2.7*x*x] for x in np.linspace(-.185,.185,13)],.0205,.020)]
def jaw_tint(V): x,y,z = V.T; lip = np.exp(-((y+.243-SMILE*x*x)/.019)**2)*(z > .5); k = 1.24-.34*step(-.29,-.40,y); return mix(np.stack([k,k,k],1),np.stack([k*1.12,k*.72,k*.72],1),lip[:,None]*.8)
J_OBJ = sculpt('Jaw',jaw,[-.3,-.46,.18],[.3,-.12,.72],'face',.0068,at_jaw,lambda X: .0024*np.sin(X[...,0]*70+X[...,2]*40)*step(-.29,-.34,X[...,1])+.0016*np.sin(X[...,1]*150+3*np.cos(X[...,0]*14))*step(-.27,-.31,X[...,1]),jaw_tint)
sculpt('Mouth',[ell([0,-.215,.38],[.178,.085,.17])],[-.2,-.32,.18],[.2,-.1,.58],'mouth',.012,at_head)
sculpt('Upper gum',run(arc(-.176,.606,.150),.021,.012),[-.2,-.22,.48],[.2,-.08,.66],'gum',.006,at_head); sculpt('Lower gum',run([[x,-.246+SMILE*.8*x*x,.592-2.7*x*x] for x in np.linspace(-.145,.145,11)],.020,.012),[-.2,-.30,.48],[.2,-.16,.66],'gum',.006,at_jaw)
sculpt('Tongue',[ell([0,-.262,.44],[.098,.030,.155],.02),cut(cap([0,-.232,.36],[0,-.234,.58],.004),.02)],[-.13,-.32,.26],[.13,-.2,.62],'tongue',.007,at_jaw)
def tooth(x, y, z, h, w, fang): tip = [x*.985,y+h,z+(.026 if fang else 0)]; z += .012*fang; return run([[x,y,z],[x*.995,y+h*.55,z+.008],tip],w,.008,w*(.36 if fang else .90))
top = [(.122,.100,.0235,1),(.079,.030,.0185,0),(.049,.034,.0185,0),(.0170,.037,.0200,0)]; low = [(.096,-.044,.0180,1),(.064,-.018,.0165,0),(.038,-.019,.0160,0),(.0125,-.020,.0155,0)]
teeth_tint = lambda y0,s: (lambda V: 1-.30*step(.022,-.004,s*(V[:,1]-y0-SMILE*V[:,0]**2))[:,None]*[.4,.9,1.4])
sculpt('Upper teeth',[t for q in (-1,1) for x,h,w,f in top for t in tooth(q*x,-.182+SMILE*x*x,.614-2.7*x*x,-h,w,f)],[-.16,-.31,.52],[.16,-.12,.68],'teeth',.0042,at_head,None,teeth_tint(-.196,-1),1)
sculpt('Lower teeth',[t for q in (-1,1) for x,h,w,f in low for t in tooth(q*x,-.244+SMILE*.8*x*x,.600-2.7*x*x,-h,w,f)],[-.16,-.30,.50],[.16,-.13,.68],'teeth',.0042,at_jaw,None,teeth_tint(-.232,1),1)
def eyeball(q):   # rings run out from the pupil, so the iris is as sharp as the mesh
    n,m = 160,120; V = [[0,0,1]]; F = []; T = [0]; A = [0]
    for j in range(1,m+1):
        t = math.pi*(j/m)**1.5
        for i in range(n): a = i*math.tau/n; V.append([math.sin(t)*math.cos(a),math.sin(t)*math.sin(a),math.cos(t)]); T.append(t); A.append(a)
    F += [(0,1+i,1+(i+1)%n) for i in range(n)]+[(1+(j-1)*n+i,1+j*n+i,1+j*n+(i+1)%n,1+(j-1)*n+(i+1)%n) for j in range(1,m) for i in range(n)]
    V,T,A = np.array(V),np.array(T),np.array(A); IR,PU = .76,.36; amber = lin(EYES); f = R.random(n); f = np.concatenate([[0],np.tile(.6*f+.4*np.roll(f,1),m)])
    u = np.clip((T-PU)/(IR-PU),0,1); iris = amber*(.75+.75*f[:,None]*(1-.4*u[:,None]))*mix(1.25,.85,u)[:,None]; iris = mix(iris,amber*[1.15,1.35,1.6]*1.1,(np.exp(-((u-.10)/.12)**2)*.45)[:,None]); iris *= (1-.82*step(.80,1,u))[:,None]
    white = mix(np.array([.050,.024,.016]),np.array([.022,.010,.008]),step(IR,1.15,T)[:,None]); C = mix(mix(np.array([.004,.003,.004]),iris,step(PU-.018,PU+.022,T)[:,None]),white,step(IR-.02,IR+.035,T)[:,None])
    V *= (BALL-.0015)*(1+.05*np.exp(-(T/.55)**2))[:,None]; g = q*.035; V = V@np.array([[math.cos(g),0,-math.sin(g)],[0,1,0],[math.sin(g),0,math.cos(g)]]); mesh(f'Eye {q}',V+EYE(q)+HEAD,F,'eye',C)
for q in (-1,1): eyeball(q)

# ---------- body ----------
HIP,ANKLE,LEG = [.34,1.24,-.03],[.412,.25,-.05],.53; LEGS = {}
for s in (-1,1):
    h,a = np.array([s*HIP[0],*HIP[1:]]),np.array([s*ANKLE[0],*ANKLE[1:]]); d = h-a; half = np.linalg.norm(d)/2; d = unit(d); pole = np.array([s*.2,0,1.]); pole = unit(pole-d*(pole@d)); LEGS[s] = (h,(h+a)/2+pole*math.sqrt(max(0,LEG**2-half**2)),a)
B = [ell([0,2.17,.0],[.75,.5,.5],.12),ell([0,1.66,.05],[.56,.5,.45],.14),ell([0,1.3,-.02],[.53,.36,.39],.16),ell([0,2.62,-.1],[.62,.34,.4],.14),cap([0,2.6,.05],[0,2.72,.42],.4,.38,.12)]
for s in (-1,1):
    e,w = [s*1.003,1.669,.051],[s*1.122,.873,.069]; h,k,a = LEGS[s]; M,F = mix(h,k,.42),mix(k,a,.36)
    B += [ell([s*.33,2.3,.38],[.37,.27,.21],.07,(-.12,s*.3,s*.16)),ell([s*.62,2.04,-.16],[.25,.48,.3],.12,(0,0,-s*.2)),ell([s*.4,2.5,-.28],[.36,.3,.22],.08,(0,0,s*.3)),ell([s*.25,1.2,-.24],[.29,.27,.26],.08),
        cap([s*.40,2.68,-.02],[s*.86,2.47,.0],.25,.27,.16),ell([s*.95,2.40,.03],[.30,.33,.32],.12,(0,0,s*.25)),cap([s*.93,2.35,.04],e,.26,.2,.1),ell([s*.96,2.04,.16],[.17,.25,.15],.07),ell([s*1.0,2.0,-.13],[.17,.29,.16],.07),ell([e[0],e[1]-.01,e[2]-.12],[.17,.17,.15],.06),ell([s*1.05,1.42,.07],[.265,.33,.27],.09),cap(e,w,.2,.185,.08),
        cap(h,k,.31,.215,.12),ell([M[0]+s*.03,M[1],M[2]+.09],[.26,.32,.22],.08),ell([k[0],k[1]+.01,k[2]+.07],[.19,.17,.17],.07),cap(k,[a[0],a[1]-.1,a[2]-.02],.2,.19,.07),ell([F[0],F[1],F[2]-.11],[.195,.27,.18],.08)]
B += [ell([0,2.75,.56],[.440,.480,.25],.12),ell([0,2.96,.48],[.35,.25,.32],.12)]
B += [cut(ell([0,2.70,1.00],[.36,.39,.36]),.08)]   # room for the face
BODY = sculpt('Body',B,[-1.45,.08,-.75],[1.45,3.4,1.1],'pelt',.026,tint=lambda V: np.full(len(V),1.))

# ---------- hands and feet ----------
for s in (-1,1):
    c,n = math.cos(s*.149),math.sin(s*.149); wrist = np.array([s*1.122,.873,.069]); place = lambda P,c=c,n=n,w=wrist: np.stack([P[...,0]*c-P[...,1]*n,P[...,0]*n+P[...,1]*c,P[...,2]],-1)+w
    S = [ell([0,-.09,0],[.235,.22,.145],.08),cap([0,.12,-.005],[0,-.02,0],.165,.19,.1),ell([-s*.12,-.10,.085],[.085,.12,.07],.05)]; claws = []; lines = []
    for j in (-1.5,-.5,.5,1.5):
        x,y = j*.122,-.265+.028*abs(j); l = [1,.96,1.05,.9][int(j+1.5)] if s > 0 else [.9,1.05,.96,1][int(j+1.5)]; a,b,d,e = [x,y,.018],[x*1.07,y-.115*l,.075],[x*1.08,y-.20*l,.080],[x*1.03,y-.262*l,.050]
        S += [cap(a,b,.074,.064,.035),cap(b,d,.064,.058,.018),cap(d,e,.058,.046,.018),ell([b[0],b[1],b[2]-.022],[.062,.050,.052],.022),ell([a[0],a[1]+.02,a[2]-.070],[.058,.052,.046],.035),cut(cap([x*.5,y+.12,-.135],[x*.85,y+.03,-.13],.004),.03)]
        lines += [cut(cap([b[0]-.05,b[1]+dy,b[2]-.074],[b[0]+.05,b[1]+dy,b[2]-.074],.004),.010) for dy in (-.018,0,.018)]; claws += run([[e[0],e[1]-.012,e[2]+.006],[e[0]+.003,e[1]-.060,e[2]+.030],[e[0],e[1]-.108,e[2]+.026]],.034,.012,.0105)
    T = [[-s*.17,-.05,.075],[-s*.275,-.15,.135],[-s*.285,-.245,.170],[-s*.262,-.305,.172]]; S += [cap(T[0],T[1],.092,.074,.06),cap(T[1],T[2],.072,.060,.02),cap(T[2],T[3],.060,.048,.02),*lines]; claws += run([T[3],[T[3][0]+s*.006,T[3][1]-.055,T[3][2]+.022],[T[3][0]+s*.014,T[3][1]-.100,T[3][2]+.014]],.035,.012,.011)
    folds = lambda X: .0032*np.sin(X[...,1]*62+5*np.sin(X[...,0]*13))*step(-.02,-.08,X[...,2])*step(-.27,-.2,X[...,1])
    sculpt(f'Hand {s}',S,[-.44,-.62,-.22],[.44,.26,.30],'hide',.0105,place,folds,lambda V: 1.02+.26*step(0,.12,V[:,2])-.22*step(-.03,-.12,V[:,2])*step(-.36,-.28,V[:,1])); bed = -.555
    sculpt(f'Claws {s}',claws,[-.44,-.76,-.06],[.44,-.25,.30],'claw',.0065,place,None,lambda V: mix(.42,1.25,step(-.50,-.60,V[:,1]-.16*step(.2,.25,np.abs(V[:,0]))*step(.10,.14,V[:,2]))),1)
    put = lambda P,s=s: P+np.array([s*.412,0,0]); S = [ell([0,.13,.12],[.24,.155,.3],.1),ell([0,.095,.34],[.32,.105,.22],.12),cap([0,.16,-.06],[0,.36,-.05],.158,.145,.1),ell([0,.09,-.1],[.165,.095,.13],.08)]; claws = []
    for j in (-1.5,-.5,.5,1.5):
        x,z = j*.160,.585-abs(j)*.045; S += [cap([x*.7,.185,.2],[x*.98,.150,z-.05],.036,.042,.045),cap([x*.95,.115,z-.09],[x,.105,z+.01],.080,.078,.035),ell([x*1.01,.092,z+.055],[.074,.070,.074],.024)]+[cut(cap([x-.05,.186-.006*i,z-.03+.024*i],[x+.05,.186-.006*i,z-.03+.024*i],.004),.012) for i in (0,1,2)]
        claws += run([[x*1.01,.112,z+.105],[x*1.02,.096,z+.165],[x*1.03,.048,z+.212]],.038,.014,.012)
    S += [keep(above(0),.02)]; sculpt(f'Foot {s}',S,[-.42,-.03,-.30],[.42,.55,.78],'hide',.0115,put,lambda X: .0034*np.sin(X[...,2]*58+4*np.sin(X[...,0]*12))*step(.14,.2,X[...,1])*step(.05,.2,X[...,2]),lambda V: .80+.26*step(.05,.26,V[:,1])); sculpt(f'Toe claws {s}',claws,[-.36,.0,.50],[.36,.2,.92],'claw',.0068,put,None,lambda V: mix(.42,1.25,step(.09,.19,V[:,2]-.585+.045/.16*np.abs(V[:,0])-.02)),1)

# ---------- the coat ----------
def scatter(o, count):   # points spread evenly over a mesh, with their normals
    me = o.data; me.calc_loop_triangles(); T = np.empty(len(me.loop_triangles)*3,int); me.loop_triangles.foreach_get('vertices',T); T = T.reshape(-1,3); P = np.empty(len(me.vertices)*3); me.vertices.foreach_get('co',P); P = P.reshape(-1,3); N = np.empty(len(P)*3); me.vertices.foreach_get('normal',N); N = N.reshape(-1,3)
    P,N = [np.stack([a[:,0],a[:,2],-a[:,1]],1) for a in (P,N)]; a,b,c = P[T[:,0]],P[T[:,1]],P[T[:,2]]; A = np.linalg.norm(np.cross(b-a,c-a),axis=1); f = R.choice(len(T),count,p=A/A.sum()); u,v = R.random(count),R.random(count); x = u+v > 1; u[x],v[x] = 1-u[x],1-v[x]; w = np.stack([1-u-v,u,v],1)[...,None]
    return (P[T[f]]*w).sum(1),unit((N[T[f]]*w).sum(1))
def lay(P, N):   # hair length and the way it lies, over the resting body (yetiLay in the game)
    x,y,z = P.T; X = np.abs(x); s = np.sign(x); hy,hz = y-HEAD[1],z-HEAD[2]; ring = np.hypot(x/.37,(hy-.03)/.40)
    arm = step(-.38,-.28,X-(.882+(2.476-y)*.15))*step(2.45,2.2,y); leg = step(1.12,.9,y)*(1-arm); head = step(-.20,.0,hz)*step(2.42,2.62,y); back = step(.2,-.5,N[:,2]); O = np.zeros_like(x)
    L = .30+.07*back-.05*step(.2,.8,N[:,2])*step(1.9,2.2,y); F = np.stack([x*.35,O-1,O-.1],1); up = step(.2,.8,N[:,1])*step(2.2,2.4,y); L += .07*up; F += np.stack([x*.75*up,.15*up,-.45*up],1)
    fore = step(1.7,1.4,y); La = .25+.05*back+fore*(.05+.12*back); La *= 1-.4*step(1.12,.95,y); Fa = np.stack([s*.16,O-1,-.12-.5*fore*(N[:,2] < .5)],1); L = mix(L,La,arm); F = mix(F,Fa,arm[:,None]); L = mix(L,.25+.05*back,leg); F = mix(F,np.stack([s*.1,O-1,O-.1],1),leg[:,None])
    # The mane fans out from the face, short at the hairline, then sweeps back and down into the chest.
    r = unit(np.stack([x,hy-.03],1)); low = step(.15,-.8,r[:,1]); Lh = mix(.15,.40,step(.92,1.30,ring))*(1+.45*low)*(1-.25*step(.5,1,r[:,1])); Fh = np.stack([r[:,0]*.95,r[:,1]*.60-.34-.45*np.abs(r[:,0]),mix(-.25,-1.0,step(1.0,1.5,ring))],1); L = mix(L,Lh,head); F = mix(F,Fh,head[:,None])
    bare = ((hz > .05) & (ring < .90)) | ((X > .84) & (y < .90)) | (y < .20); return np.where(bare,0,L),F,head
def grow(name, P, N, L, F, mat, radius, k=8, stand=.2, clump=(.17,.05), loose=.35, droop=.10, tone=(.86,1.04), press=True, bend=1, hold_=(.62,.78)):
    ok = L > .004; P,N,L,F = P[ok],N[ok],L[ok],F[ok]; n = len(P); F = F+R.normal(size=(n,3))*[.16,.11,.16]; D = F-N*(F*N).sum(1,keepdims=True); D = unit(unit(D)+N*stand*R.uniform(.5,1.5,(n,1))); L = L*R.uniform(.72,1.18,n); t = np.linspace(0,1,k)
    side = unit(np.cross(D,N)); wave,ph = R.normal(size=n)*.035,R.uniform(0,6.3,n); C = P[:,None]+D[:,None]*(L[:,None]*t)[...,None]-np.array([0,1,0])*(droop*L[:,None]*t**2)[...,None]*1.6-N[:,None]*(L[:,None]*stand*bend*.55*t**2)[...,None]+side[:,None]*(wave[:,None]*L[:,None]*2*np.sin(t*5+ph[:,None])*t)[...,None]; T = R.uniform(*tone,n)
    for size,hold in zip(clump,hold_):   # locks within locks: each strand leans toward the tip of its lead hair
        lead = R.choice(n,max(1,int(n*0+len(P)*0+area_of(P,size))),replace=False); K = KDTree(len(lead)); [K.insert(P[i]+N[i]*.05,j) for j,i in enumerate(lead)]; K.balance(); own = np.array([lead[K.find(p)[1]] for p in P+N*.05]); w = hold*(1-loose*R.random(n))[:,None]*t**1.35; C = C+(C[own]-C)*w[...,None]; T *= mix(1,R.uniform(.78,1.08,n)[own],.8)
    if press and SQUEEZE: C = SQUEEZE(C-HEAD)+HEAD
    if PACK: LOCKS.append((name,mat,P,N,C,T)); return
    h = bpy.data.hair_curves.new(name); h.add_curves([k]*n); h.points.foreach_set('position',world(C).astype('f').ravel()); (h.attributes.get('radius') or h.attributes.new('radius','FLOAT','POINT')).data.foreach_set('value',(np.broadcast_to(radius*(1-.82*t**1.6),(n,k))*R.uniform(.75,1.2,(n,1))).astype('f').ravel()); h.attributes.new('tone','FLOAT_COLOR','CURVE').data.foreach_set('color',np.stack([T,T*.992,T*.985,np.ones(n)],1).astype('f').ravel())
    h.materials.append(MAT[mat]); o = bpy.data.objects.new(name,h); SC.collection.objects.link(o); return o
def area_of(P, size):   # how many locks of this size cover the area these roots stand on
    return min(len(P)//2,len(np.unique(np.floor(P/size),axis=0))*1.15)
DENSE = float(os.environ.get('FUR','.3' if PACK else '1')); LOCKS = []
# ---------- headwear, fitted to his head (x across, y up, z out of the face, from the middle of the head) ----------
def plain(name, color, rough, **k): return material(name,color,rough,False,**k)
def woven(name, scale, depth):   # yarn: every loop catches the light
    m,t,b = material(name,(1,1,1),.92,True,Sheen_Weight=.5); g = t.nodes.new('ShaderNodeTexCoord'); n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 3; u = t.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = depth; u.inputs['Distance'].default_value = .006; t.links.new(g.outputs['Object'],n.inputs['Vector']); t.links.new(n.outputs[0],u.inputs['Height']); t.links.new(u.outputs[0],b.inputs['Normal'])
woven('wool',95,.7); woven('terry',150,1); woven('horn',26,.5); MAT['horn'].node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .42
_,t,b = plain('gold',(.83,.47,.09),.24,Metallic=1); g = t.nodes.new('ShaderNodeTexVoronoi'); g.inputs['Scale'].default_value = 26; g.feature = 'SMOOTH_F1'; c = t.nodes.new('ShaderNodeTexCoord'); u = t.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .16; u.inputs['Distance'].default_value = .01; t.links.new(c.outputs['Object'],g.inputs['Vector']); t.links.new(g.outputs[0],u.inputs['Height']); t.links.new(u.outputs[0],b.inputs['Normal'])   # hammered
plain('ice',(.45,.80,.88),.06,Transmission_Weight=.35,Coat_Weight=1,Emission_Color=(.25,.7,.8,1),Emission_Strength=.35); plain('leather',(.030,.026,.050),.45,Coat_Weight=.25); plain('steel',(.62,.64,.68),.25,Metallic=1); plain('shell',(.32,.045,.03),.35,Coat_Weight=.5); plain('honey',(.84,.47,.10),.38,Coat_Weight=.4); plain('blue lens',(.035,.27,.66),.04,Metallic=.75,Coat_Weight=1)
EMBER,CREAM,HONEY = lin('#e8562a'),lin('#f8f6fb'),lin('#edb65a'); furry('plush',lin('#f7693b')); furry('dyed',lin(EYES)**1.35*[1.15,.85,.7],(.16,.10,.09)); furry('pom',CREAM)
MID = .03; SQUEEZE = None
def solid(objs):
    V,F = [],[]
    for o in objs: n = len(V); V += [v.co.copy() for v in o.data.vertices]; F += [[i+n for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(V,F)
SKULL = solid([F_OBJ,BODY])
def girth(y, tilt=0, n=144):   # how far his head reaches at this height, all the way round, bridging the hollows
    A = np.linspace(0,math.tau,n,endpoint=False); r = []
    for a in A:
        d = np.array([math.sin(a),0,math.cos(a)]); o = np.array([0,y+tilt*math.cos(a),MID])+HEAD; h = SKULL.ray_cast(Vector(world(o+d*.75)),Vector(world(-d)),.75); r.append(.75-h[3] if h[0] else .2)
    r = np.array(r)
    for _ in range(500): r = np.maximum(r,(np.roll(r,1)+np.roll(r,-1))/2)
    for _ in range(6): r = (np.roll(r,1)+2*r+np.roll(r,-1))/4
    return A,r
def around(name, y, tilt, gap, half, thick, mat, tint=None, sides=20, square=.45, lean=0, wave=None, on=None):   # a band of cloth, leather or metal round the head
    A,r = girth(y if on is None else on,tilt); r = r+gap; V = []; n = len(A)
    for i,a in enumerate(A):
        for j in range(sides):
            b = j*math.tau/sides; u = math.copysign(abs(math.sin(b))**square,math.sin(b))*half; w = math.copysign(abs(math.cos(b))**square,math.cos(b))*thick/2; q = r[i]+w+lean*u+(wave(a,u) if wave else 0); V.append([math.sin(a)*q,y+tilt*math.cos(a)+u,MID+math.cos(a)*q])
    F = [(i*sides+j,((i+1)%n)*sides+j,((i+1)%n)*sides+(j+1)%sides,i*sides+(j+1)%sides) for i in range(n) for j in range(sides)]; V = np.array(V); mesh(name,V+HEAD,F,mat,None if tint is None else tint(V-[0,y,0]-np.stack([0*V[:,0],tilt*(V[:,2]-MID)/np.maximum(np.hypot(V[:,0],V[:,2]-MID),1e-6),0*V[:,0]],1))); return A,r
def cinch(y, tilt, gap, half, soft=.035, cap=None):   # hair is held down under a band, and springs back above and below it
    A,r = girth(y,tilt); A = np.append(A,math.tau); r = np.append(r,r[0])+gap
    def f(P):
        x,Y,z = P[...,0],P[...,1],P[...,2]-MID; q = np.hypot(x,z); a = np.arctan2(x,z)%math.tau; lim = np.interp(a,A,r); u = Y-y-tilt*np.cos(a); w = step(half+soft,half,np.abs(u)) if cap is None else step(-half-soft,-half,u); k = np.where(q > lim,mix(1,lim/np.maximum(q,1e-6),w),1); O = P.copy(); O[...,0] = x*k; O[...,2] = z*k+MID; return O if cap is None else cap(O,u)
    return f
def place(c, rx=0, ry=0, rz=0):   # sets a part built at the origin on his head
    ca,sa,cb,sb,cg,sg = math.cos(rx),math.sin(rx),math.cos(ry),math.sin(ry),math.cos(rz),math.sin(rz); M = np.array([[cb,0,sb],[0,1,0],[-sb,0,cb]])@np.array([[1,0,0],[0,ca,-sa],[0,sa,ca]])@np.array([[cg,-sg,0],[sg,cg,0],[0,0,1]]); return lambda P: P@M.T+np.array(c)+HEAD
def ball(o_name, c, r, mat, count, long, radius, mat_skin='pelt', **k):   # a fluffy ball
    o = sculpt(o_name,[ell(c,r)],np.array(c)-np.array(r)-.03,np.array(c)+np.array(r)+.03,mat_skin,.012,at_head,None,lambda V: np.ones(len(V))); P,N = scatter(o,int(count*DENSE)); grow(o_name+' fluff',P,N,np.full(len(P),long),N*1.0+[0,-.15,0],mat,radius,6,2.2,(.045,.018),.5,.06,(.78,1.05),False,0,**k)
def horns():
    for q in (-1,1):
        n = 46; C = np.array([[.27,.30,.02],[.44,.42,.02],[.575,.57,.05],[.625,.75,.10],[.585,.92,.165],[.50,1.03,.215]]); t = np.linspace(0,5,n); i = np.clip(t.astype(int),0,4); f = (t-i)[:,None]; a,b,c,d = C[np.maximum(i-1,0)],C[i],C[i+1],C[np.minimum(i+2,5)]; P = .5*(2*b+(c-a)*f+(2*a-5*b+4*c-d)*f**2+(3*b-a-3*c+d)*f**3); P[:,0] *= q; u = np.linspace(0,1,n); r = mix(.112,.011,u**1.15)*(1+.055*np.sin(u*105)*step(.75,.45,u))
        def tone(V, P=P, u=u): k = u[((V[:,None]-P[None])**2).sum(-1).argmin(1)]; ring = .5+.5*np.sin(k*105); c = mix(np.array([.20,.115,.055]),np.array([.86,.72,.50]),step(.05,.62,k)[:,None]); return mix(c,np.array([.10,.06,.035]),step(.86,1,k)[:,None]*.7)*(1-.30*ring*step(.75,.45,k))[:,None]
        sculpt(f'Horn {q}',[cap(P[j],P[j+1],r[j],r[j+1],.004) for j in range(n-1)],[min(q*.1,q*.78),.12,-.16],[max(q*.1,q*.78),1.1,.30],'horn',.0095,at_head,lambda X: .0016*np.sin(X[...,1]*90+X[...,0]*60)*np.sin(X[...,2]*80),tone,1)
def mohawk():
    P,N = [np.concatenate(v) for v in zip(scatter(BODY,int(1500000*DENSE)),scatter(F_OBJ,int(500000*DENSE)))]; x,y,z = (P-HEAD).T; ok = (np.abs(x) < .052+.02*np.cos(z*4)) & (y > .30) & (z < .47) & (z > -.50); P,N = P[ok],N[ok]; z = z[ok]; f = (z+.5)/.97; long = .47*np.sin(np.clip(.18+.80*f,0,1)*math.pi)**.6*(1-.25*f)+.06
    grow('Mohawk',P,N,long,np.stack([(P[:,0])*1.2,np.full(len(P),1.3),(z-.05)*.9-.10],1)+N*.4,'dyed',.0034,9,1.6,(.115,),.04,-.03,(.80,1.06),False,.0,(1,))
def muffs():
    n = 80; T = np.linspace(-.12,math.pi+.12,n); V = []; F = []; m = 14
    for i,t in enumerate(T):
        c,s_ = math.cos(t),math.sin(t); p = np.array([.565*c,.05+.600*max(s_,-.2),.06]); o = np.array([c,s_,0])
        for j in range(m): b = j*math.tau/m; V.append(p+o*.019*math.copysign(abs(math.cos(b))**.6,math.cos(b))+np.array([0,0,1])*.052*math.copysign(abs(math.sin(b))**.6,math.sin(b)))
    F = [(i*m+j,(i+1)*m+j,(i+1)*m+(j+1)%m,i*m+(j+1)%m) for i in range(n-1) for j in range(m)]+[tuple(range(m)),tuple((n-1)*m+j for j in range(m))]; mesh('Muff band',np.array(V)+HEAD,F,'honey')
    for q in (-1,1):
        sculpt(f'Muff shell {q}',[ell([q*.575,.0,.06],[.052,.150,.150],.02),ell([q*.622,.0,.06],[.022,.085,.085],.015),cut(ell([q*.655,.0,.06],[.022,.052,.052]),.008)],[min(q*.50,q*.68),-.2,-.14],[max(q*.50,q*.68),.2,.26],'shell',.008,at_head); ball(f'Muff {q}',[q*.500,.0,.06],[.075,.165,.165],'plush',52000,.075,.0026,'shell')
def goggles():
    A,r = around('Goggle strap',.335,.02,.028,.043,.018,'leather'); around('Strap stitch',.335+.032,.02,.0365,.0022,.004,'honey',on=.335); around('Strap stitch 2',.335-.032,.02,.0365,.0022,.004,'honey',on=.335)
    for q in (-1,1):
        T = place([q*.178,.345,.505],-.50,q*.27); box_ = [-.23,-.2,-.16],[.23,.2,.12]
        ring_ = lambda rx,ry,z,w,k=.006,n=52: [cap([rx*math.cos(a),ry*math.sin(a),z],[rx*math.cos(b),ry*math.sin(b),z],w,w,k) for a,b in zip(np.linspace(0,math.tau,n+1)[:-1],np.linspace(0,math.tau,n+1)[1:])]
        sculpt(f'Goggle cup {q}',[ell([0,0,-.045],[.176,.143,.085],.02),cut(ell([0,0,.075],[.150,.118,.10]),.01)],*box_,'leather',.0075,T); sculpt(f'Goggle rim {q}',ring_(.158,.126,.004,.0165),*box_,'steel',.006,T); sculpt(f'Goggle rim inner {q}',ring_(.147,.115,.014,.0075),*box_,'honey',.005,T)
        sculpt(f'Goggle lens {q}',[ell([0,0,-.004],[.150,.118,.040])],*box_,'blue lens',.0065,T); [sculpt(f'Goggle rivet {q} {i}',[ell([.166*math.cos(a),.134*math.sin(a),.012],[.0085,.0085,.007])],[.166*math.cos(a)-.02,.134*math.sin(a)-.02,-.01],[.166*math.cos(a)+.02,.134*math.sin(a)+.02,.03],'honey',.003,T) for i,a in enumerate(np.arange(.4,6.6,math.tau/6))]
    sculpt('Goggle bridge',[cap([-.045,.335,.565],[.045,.335,.565],.021,.021,.01),ell([0,.335,.575],[.026,.032,.02],.01)],[-.1,.27,.5],[.1,.4,.63],'steel',.006,at_head)
def crown():
    y,tilt = .350,.02; A,r = girth(y,tilt); f_ = np.linspace(0,math.tau,280,endpoint=False); r = np.interp(f_,np.append(A,math.tau),np.append(r,r[0])); A = f_; r = r+.035; n = len(A); m = 26; V = []; k = np.abs((A/math.tau*7+.5)%1-.5)*2; tall = np.where((A < .45) | (A > math.tau-.45),1.30,1.); h = .105+.185*tall*(1-k)**1.55
    for i,a in enumerate(A):
        for j in range(m+1): v = -.055+(h[i]+.055)*j/m; q = r[i]+.20*max(0,v)**1.3; V.append([math.sin(a)*q,y+tilt*math.cos(a)+v,MID+math.cos(a)*q])
    F = [(i*(m+1)+j,((i+1)%n)*(m+1)+j,((i+1)%n)*(m+1)+j+1,i*(m+1)+j+1) for i in range(n) for j in range(m)]; o = mesh('Crown',np.array(V)+HEAD,F,'gold'); d = o.modifiers.new('Thick','SOLIDIFY'); d.thickness = .016; d.offset = 0
    E = np.array(V).reshape(n,m+1,3); lo_,hi_ = E.min((0,1))-.05,E.max((0,1))+.06; bead = lambda R_,w: [cap(R_[i],R_[(i+1)%n],w,w,.002) for i in range(n)]
    def tube(name, R_, w, mat):
        c = bpy.data.curves.new(name,'CURVE'); c.dimensions = '3D'; c.bevel_depth = w; c.bevel_resolution = 4; sp = c.splines.new('POLY'); sp.points.add(len(R_)-1); sp.use_cyclic_u = True; sp.points.foreach_set('co',np.concatenate([world(R_+HEAD),np.ones((len(R_),1))],1).ravel()); c.materials.append(MAT[mat]); SC.collection.objects.link(bpy.data.objects.new(name,c))
    tube('Crown edge',E[:,-1],.0115,'gold'); tube('Crown foot',E[:,0],.0165,'gold'); tube('Crown line',E[:,12]*[1.012,0,1.012]+np.stack([0*A,y+tilt*np.cos(A)+.052,-.012*0*A],1),.0075,'gold')
    for p_ in range(7):
        i = int(round(p_*n/7))%n; j = int(round((p_+.5)*n/7))%n; T,B_ = E[i,-1],E[j,0]; sculpt(f'Crown tip {p_}',[ell(T+[0,.018,0],[.027]*3)],T-.05,T+.07,'gold',.006,at_head); a = A[j]; g = B_+np.array([math.sin(a)*.012,.052,math.cos(a)*.012]); sculpt(f'Crown gem {p_}',[ell(g,[.024,.028,.024])],g-.05,g+.05,'ice',.005,at_head)
    c = E[0,m//2+1]+np.array([0,.055,.022]); flake = []   # a snowflake on the front peak
    for i in range(6):
        a = i*math.pi/3+math.pi/6; d_ = np.array([math.cos(a),math.sin(a),0]); flake.append(cap(c,c+d_*.098,.0088,.0072,.003))
        for b in (-.9,.9): e = np.array([math.cos(a+b),math.sin(a+b),0]); flake += [cap(c+d_*.052,c+d_*.052+e*.034,.0070,.0058,.003),cap(c+d_*.076,c+d_*.076+e*.022,.0062,.0052,.003)]
    sculpt('Crown snowflake',flake+[ell(c,[.024,.024,.016],.004)],c-.12,c+.12,'ice',.0042,place([0,0,0]),None,None,1)
BC,BR = np.array([0,.28,.03]),np.array([.485,.485,.535])
def pom():
    rib = lambda k,n=62: (lambda X: k*np.cos(np.arctan2(X[...,0]-BC[0],X[...,2]-BC[2])*n)*step(.05,.16,np.hypot(X[...,0],X[...,2]-BC[2]))*(1+.35*np.sin(X[...,1]*190)))
    def stripes(V): y = V[:,1]+.0*V[:,0]; c = np.tile(EMBER,(len(V),1)); [c.__setitem__(np.abs(y-m) < .017,HONEY) for m in (.475,.548,.621)]; return c
    sculpt('Beanie',[ell(BC,BR),cut(ell(BC,BR-.035)),keep(above(.27),.01)],BC-BR-.05,BC+BR+.05,'wool',.0095,at_head,rib(.0062,58),stripes,1); sculpt('Beanie cuff',[ell(BC+[0,-.01,0],BR+[.030,.05,.030]),cut(ell(BC,BR-.03)),keep(above(.215),.045),keep(('',0,lambda X: X[...,1]-.345),.045)],BC-BR-.08,BC+BR+.08,'wool',.0095,at_head,rib(.0070,74),lambda V: np.tile(CREAM,(len(V),1)),1); ball('Pom',[0,.835,.0],[.085,.085,.085],'pom',42000,.085,.0028)
def pom_press(P):
    o = (P-BC)/(BR-.03); k = np.linalg.norm(o,axis=-1); w = step(.17,.26,P[...,1]); s_ = np.where(k > 1,mix(1,1/np.maximum(k,1e-6),w),1); return BC+(P-BC)*s_[...,None]
def sweat():
    around('Sweatband',.290,.050,.030,.078,.046,'terry',lambda V: np.where((np.abs(V[:,1]) < .021)[:,None],CREAM,EMBER),40,.55,0,lambda a,u: .0045*math.sin(a*23)*math.cos(u*30))
def ears_press(P):
    x,y,z = P[...,0],P[...,1],P[...,2]; d = np.hypot(y/.26,(z-.06)/.26); w = step(1.15,.75,d); lim = .44; O = P.copy(); O[...,0] = np.where(np.abs(x) > lim,mix(x,np.sign(x)*lim,w),x)
    a = np.hypot(x/.545,(y-.05)/.580); u = step(.115,.06,np.abs(z-.06))*(y > 0); k = np.where(a > 1,mix(1,1/np.maximum(a,1e-6),u),1); O[...,0] *= k; O[...,1] = (O[...,1]-.05)*k+.05; return O
def side_press(P):   # shaved close beside a mohawk
    x,y,z = P[...,0],P[...,1],P[...,2]; c = np.array([0,.05,.02]); o = (P-c)/[.455,.465,.60]; k = np.linalg.norm(o,axis=-1); w = step(.15,.33,y); return c+(P-c)*np.where(k > 1,mix(1,1/np.maximum(k,1e-6),w),1)[...,None]
HATS = {'horns':(horns,None),'mohawk':(mohawk,side_press),'muffs':(muffs,ears_press),'goggles':(goggles,cinch(.335,.02,.018,.045)),'crown':(crown,cinch(.350,.02,.022,.06)),'pom':(pom,pom_press),'sweat':(sweat,cinch(.290,.050,.014,.075))}
SQUEEZE = HATS[LOOK['acc']][1] if LOOK['acc'] in HATS else None
P,N = scatter(BODY,int(120000*DENSE)); L,F,H = lay(P,N); grow('Underfur',P,N,L*.42,F,'fur',.0034,6,.42,(.07,.03),.6,.04,(.55,.74))
P,N = scatter(BODY,int(210000*DENSE)); L,F,H = lay(P,N); on = H < .5; grow('Coat',P[on],N[on],L[on],F[on],'fur',.0036,loose=.22,clump=(.19,.06),tone=(.80,1.04))
P,N = scatter(BODY,int(420000*DENSE)); L,F,H = lay(P,N); on = H >= .5; grow('Mane',P[on],N[on],L[on],F[on],'fur',.0030,9,.30,(.16,.045),.25,.16,(.82,1.05))
# A thin beard and sideburns soften the edge of the face, and fine down covers the skin.
def edge(o, count, inner, outer, long):
    P,N = scatter(o,count); x,y,z = (P-HEAD).T; r = np.where(z < .12,1.1,np.hypot(x/.37,(y-.03)/.40)); a = unit(np.stack([x,y-.03],1)); ok = (R.random(len(P)) < step(inner,outer,r)) & ((z > .1) | (y > -.1)); return P[ok],N[ok],(long*(mix(.45,1,step(inner,outer,r))+.9*step(.92,1.06,r)))[ok],np.stack([a[:,0],a[:,1]*.8-.35,np.full(len(P),-.35)],1)[ok]
grow('Hairline',*edge(F_OBJ,int(80000*DENSE),.72,1.0,.15),'fur',.0022,7,.30,(.07,.025),.35,.14); grow('Beard',*edge(J_OBJ,int(45000*DENSE),.78,1.02,.17),'fur',.0022,7,.28,(.07,.025),.35,.2)
if LOOK['acc'] in HATS: HATS[LOOK['acc']][0]()

# ---------- for the game ----------
if PACK:
    import base64, json, bmesh
    acc = LOOK['acc']; whole = {}; BONES = {}   # which shapes each bone moves, for blending: 0 torso, 1-2 arms, 3-4 forearms, 5-6 thighs, 7-8 shins, 9 head
    n = 5; per = (len(B)-n-3)//2; BONES[0] = B[:n]; BONES[9] = B[-3:-1]
    for i in (0,1): b = B[n+i*per:n+(i+1)*per]; BONES[0] = BONES[0]+b[:5]; BONES[1+i] = b[5:9]; BONES[3+i] = b[9:12]; BONES[5+i] = b[12:14]; BONES[7+i] = b[14:]
    def binds(P):   # the two bones that move each point, and how much the first one does
        D = np.stack([field(BONES[k],P) for k in range(10)],1); W = np.exp(-(D-D.min(1,keepdims=True))/.055); o = np.argsort(-W,1)[:,:2]; w = np.take_along_axis(W,o,1); return o,w[:,0]/w.sum(1)
    game = lambda P: np.stack([P[:,0],P[:,2],-P[:,1]],1)
    def data(me): P = np.empty(len(me.vertices)*3); me.vertices.foreach_get('co',P); N = np.empty(len(P)); me.vertices.foreach_get('normal',N); return P.reshape(-1,3),N.reshape(-1,3)
    J0 = HEAD+JAW; spin = lambda s: np.array([[math.cos(s*.149),-math.sin(s*.149),0],[math.sin(s*.149),math.cos(s*.149),0],[0,0,1]]); I3 = np.eye(3); at = lambda c,M=I3: (np.array(c,float),M)
    PARTS = {'Face':('head','face',8200),'Upper gum':('head','gum',260),'Upper teeth':('head','teeth',1100),'Mouth':('head','mouth',120),'Jaw':('jaw','face',2300),'Lower gum':('jaw','gum',220),'Lower teeth':('jaw','teeth',700),'Tongue':('tongue','tongue',260),'Body':('body','pelt',5200)}
    for i,s in enumerate((-1,1)): PARTS |= {f'Hand {s}':(f'hand{i}','hide',2700),f'Claws {s}':(f'hand{i}','claw',420),f'Foot {s}':(f'foot{i}','hide',2100),f'Toe claws {s}':(f'foot{i}','claw',360)}
    HOME = {'head':at(HEAD),'jaw':at(J0),'tongue':at(J0),'body':at([0,0,0]),**{f'hand{i}':at([s*1.122,.873,.069],spin(s)) for i,s in enumerate((-1,1))},**{f'foot{i}':at([s*.412,0,0]) for i,s in enumerate((-1,1))}}
    BUDGET = {'none':0,'horns':2600,'mohawk':0,'muffs':2600,'goggles':6200,'crown':7000,'pom':6000,'sweat':1500}[acc]
    if acc == 'none': chosen = [(bpy.data.objects[k],*v) for k,v in PARTS.items()]
    else:
        mine = [o for o in SC.collection.objects if o.type in ('MESH','CURVE') and o.name not in PARTS and not o.name.startswith('Eye')]; dep = bpy.context.evaluated_depsgraph_get()
        for o in list(mine):   # tubes and thickened sheets become plain meshes
            if o.type == 'CURVE' or o.modifiers: me = bpy.data.meshes.new_from_object(o.evaluated_get(dep),preserve_all_data_layers=True,depsgraph=dep); q = bpy.data.objects.new(o.name+' solid',me); SC.collection.objects.link(q); mine[mine.index(o)] = q; bpy.data.objects.remove(o)
        for o in list(mine):   # stripes are cut apart first, or simplifying the mesh would smear them
            if o.name not in ('Beanie','Sweatband'): continue
            b = bmesh.new(); b.from_mesh(o.data)
            if o.name == 'Beanie':
                for h in (.458,.492,.531,.565,.604,.638): bmesh.ops.bisect_plane(b,geom=[*b.verts,*b.edges,*b.faces],plane_co=(0,0,HEAD[1]+h),plane_no=(0,0,1))
            me = bpy.data.meshes.new(o.name+' cut'); me.materials.append(o.data.materials[0]); b.to_mesh(me); b.free(); c = np.empty(len(me.vertices)*4); me.color_attributes['tint'].data.foreach_get('color',c); c = c.reshape(-1,4)[:,:3]; V,_n = data(me); two = [EMBER,HONEY if o.name == 'Beanie' else CREAM]; mine.remove(o)
            face = [int(any(abs(V[list(f.vertices),2].mean()-HEAD[1]-h) < .017 for h in (.475,.548,.621))) if o.name == 'Beanie' else int(np.linalg.norm(c[list(f.vertices)].mean(0)-two[1]) < np.linalg.norm(c[list(f.vertices)].mean(0)-two[0])) for f in me.polygons]
            for k in (0,1):
                q = bpy.data.objects.new(f'{o.name} {k}',me.copy()); q.data.color_attributes['tint'].data.foreach_set('color',np.tile([*two[k],1],len(V)).astype('f')); b = bmesh.new(); b.from_mesh(q.data); b.faces.ensure_lookup_table(); bmesh.ops.delete(b,geom=[b.faces[i] for i,v in enumerate(face) if v != k],context='FACES'); b.to_mesh(q.data); b.free(); SC.collection.objects.link(q); mine.append(q)
            whole[o.name] = data(o.data); bpy.data.objects.remove(o)
        size = {o:sum(len(f.vertices)-2 for f in o.data.polygons) for o in mine}; k = BUDGET/max(1,sum(v**.6 for v in size.values())); chosen = [(o,'head',o.data.materials[0].name.replace(' ','_'),max(24,size[o]**.6*k)) for o in mine]
    fine = {}
    for o,_,_,tris in chosen:   # fewer triangles, shaded with the detailed sculpt's own normals and colors
        P,N = data(o.data)
        if o.name[:-2] in whole: Q,M_ = whole[o.name[:-2]]; K = KDTree(len(Q)); [K.insert(p,i) for i,p in enumerate(Q)]; K.balance(); N = M_[[K.find(p)[1] for p in P]]
        K = KDTree(len(P)); [K.insert(p,i) for i,p in enumerate(P)]; K.balance(); a = o.data.color_attributes.get('tint'); c = np.ones((len(P),4))
        if a: v = np.empty(len(P)*4); a.data.foreach_get('color',v); c = v.reshape(-1,4)
        fine[o.name] = (K,N,c[:,:3]); [o.data.color_attributes.remove(x) for x in list(o.data.color_attributes)]; r = tris/sum(len(f.vertices)-2 for f in o.data.polygons)
        if r < .97: m = o.modifiers.new('Fewer','DECIMATE'); m.ratio = r
    bpy.context.view_layer.update(); dep = bpy.context.evaluated_depsgraph_get()
    for o,*_ in chosen: me = bpy.data.meshes.new_from_object(o.evaluated_get(dep),depsgraph=dep); o.modifiers.clear(); o.data = me
    SC.render.engine = 'CYCLES'; SC.cycles.samples = 32; w = bpy.data.worlds.new('Sky'); SC.world = w; w.light_settings.distance = .22
    for o,*_ in chosen:
        [x.select_set(False) for x in bpy.data.objects]; a = o.data.color_attributes.new('ao','FLOAT_COLOR','POINT'); o.data.color_attributes.active_color = a; bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
    raw = b''; parts,locks = [],[]; u16 = lambda a: np.asarray(a).astype('<u2').tobytes(); u8 = lambda a: np.round(np.clip(a,0,1)*255).astype('u1').tobytes(); i8 = lambda a: np.round(np.clip(a,-1,1)*127).astype('i1').tobytes(); tris = 0
    def fit(P): lo,hi = P.min(0),P.max(0)+1e-6; return lo,hi,np.round((P-lo)/(hi-lo)*65535)
    def even(b): return b+b'\0'*(len(b)%2)
    for o,bone,mat,_ in chosen:
        me = o.data; me.calc_loop_triangles(); T = np.empty(len(me.loop_triangles)*3,int); me.loop_triangles.foreach_get('vertices',T); P,_n = data(me); K,N,c = fine[o.name]; near = np.array([K.find(p)[1] for p in P]); N,c = N[near],c[near]; ao = np.empty(len(P)*4); me.color_attributes['ao'].data.foreach_get('color',ao); ao = ao.reshape(-1,4)[:,0]
        W = game(P); N = game(N); O,M = HOME[bone]; L = (W-O)@M; N = N@M; lo,hi,q = fit(L); col = np.clip(c,0,2.1)**(1/2.2)*(.55+.45*np.clip(ao*1.1,0,1))[:,None]/1.4   # the game mixes color as it is shown
        e = {'on':bone,'mat':mat,'v':len(P),'i':len(T),'lo':lo.round(5).tolist(),'hi':hi.round(5).tolist()}; block = u16(q)+u16(T)+i8(N)+u8(col)
        if bone == 'body': b,w = binds(W); block += b.astype('u1').tobytes()+u8(w); e['skin'] = 1
        raw += even(block); parts.append(e); tris += len(T)//3
    # Each lock keeps the curve of one lead strand. The mane is packed with each hat, since the hat presses it flat.
    WANT = {'Underfur':(2500,.070,3),'Coat':(3100,.064,0),'Mane':(1650,.055,0),'Hairline':(1000,.030,0),'Beard':(520,.034,0),'Mohawk':(460,.075,0)}; groups = {}
    for name,mat,P,N,C,T in LOCKS:
        if name == 'Beard': o = C-C[:,:1]; C = C[:,:1]+o*1.7+np.linspace(0,1,C.shape[1])[None,:,None]**1.5*np.array([0,-.10,.02])   # fewer locks, so each hangs longer
        count,wide,kind = WANT.get(name,(420,.026,3)); top = binds(P)[0][:,0] == 9
        if name in ('Underfur','Coat'):
            pick = R.permutation(len(P))[:count]; sets = [('body',pick[~top[pick]]),('head',pick[top[pick]])]
        else: sets = [('head' if name in ('Mane','Hairline','Beard') else mat,R.permutation(len(P))[:count])]
        for g,i in sets:
            if len(i) and (g != 'body' or acc == 'none'): k = C.shape[1]; groups.setdefault(g,[]).append((C[i][:,[0,(k-1)//2,k-1]],N[i],np.full(len(i),wide),T[i],np.full(len(i),kind),2 if name == 'Beard' else int(name in ('Hairline','Mane') or g not in ('body','head'))))
    for g,v in groups.items():
        C = np.concatenate([x[0] for x in v]); N,w,T,k = [np.concatenate([x[j] for x in v]) for j in (1,2,3,4)]; code = np.concatenate([np.full(len(x[1]),x[5]) for x in v]); held = code > 0; b,m = binds(C[:,0]); b[held & (b[:,0] != 9) & (C[:,0,1] > 2.35)] = 9; b[held & (C[:,0,1] > 2.35)] = 9
        if g not in ('body','head'): b[:] = 9
        b[code == 2] = 10   # the beard hangs from the jaw
        o = R.permutation(len(C)); C,N,w,T,k,b,m = C[o],N[o],w[o],T[o],k[o],b[o],m[o]; lo,hi,q = fit(C.reshape(-1,3)); raw += even(u16(q)+i8(N)+u8(w/.1)+u8(T/1.2)+k.astype('u1').tobytes()+b.astype('u1').tobytes()+u8(m)); locks.append({'mat':g,'n':len(C),'lo':lo.round(5).tolist(),'hi':hi.round(5).tolist()}); tris += int((np.where(k == 3,2,4)).sum())
    info = json.dumps({'parts':parts,'locks':locks,**({'flat':1} if acc == 'pom' else {})},separators=(',',':')); path = os.path.join(HERE,'..','web','yeti.js' if acc == 'none' else f'skins/yeti-{acc}.js')
    with open(path,'w') as f: f.write('// Made by blender/yeti.py. Do not edit by hand.\n'+('window.Yeti = ' if acc == 'none' else f"(window.GlacierSkins = window.GlacierSkins || {{}})['yeti-{acc}'] = ")+info[:-1]+',"data":"'+base64.b64encode(raw).decode()+'"};\n')
    print('PACKED',os.path.basename(path),tris,'triangles',os.path.getsize(path)//1024,'KB',sorted({p_['mat'] for p_ in parts}),{l['mat']:l['n'] for l in locks}); sys.exit(0)

# ---------- the set ----------
m,t,b = material('snow',(.86,.90,.97),.6,False,Subsurface_Weight=.3,Subsurface_Scale=.1); g = 60; X,Z = np.meshgrid(np.linspace(-14,14,g*2),np.linspace(-14,14,g*2),indexing='ij'); Y = .05*np.sin(X*.9+Z*.4)*np.cos(Z*.7)+.035; i = np.arange(g*2*g*2).reshape(g*2,g*2); mesh('Snow',np.stack([X,Y,Z],-1).reshape(-1,3),np.stack([i[:-1,:-1],i[1:,:-1],i[1:,1:],i[:-1,1:]],-1).reshape(-1,4),'snow')
w = bpy.data.worlds.new('Sky'); SC.world = w; w.use_nodes = True; t = w.node_tree; bg = t.nodes['Background']; gc = t.nodes.new('ShaderNodeTexCoord'); sp = t.nodes.new('ShaderNodeSeparateXYZ'); rp = t.nodes.new('ShaderNodeValToRGB'); e = rp.color_ramp.elements; e[0].position = .0; e[0].color = (.62,.74,.90,1); e[1].position = .7; e[1].color = (.10,.24,.55,1); t.links.new(gc.outputs['Generated'],sp.inputs[0]); t.links.new(sp.outputs[2],rp.inputs[0]); t.links.new(rp.outputs[0],bg.inputs[0]); bg.inputs[1].default_value = .42
def light(name, kind, power, color, pos, to, size): d = bpy.data.lights.new(name,kind); d.energy = power; d.color = color; o = bpy.data.objects.new(name,d); SC.collection.objects.link(o); o.location = pos; o.rotation_euler = (Vector(to)-Vector(pos)).to_track_quat('-Z','Y').to_euler(); setattr(d,'angle' if kind == 'SUN' else 'size',size)
light('Sun','SUN',3.3,(1,.90,.76),(-6,-5,5),(0,0,1.8),.05); light('Soft','AREA',95,(.92,.95,1),(3.5,-5,3.4),(0,-.4,2.2),3); light('Sparkle','AREA',26,(1,.98,.94),(-1.3,-5.2,4.3),(0,-.9,2.7),.55); light('Rim','AREA',260,(.80,.90,1),(3,5,4.5),(0,0,2.2),2.5)
VIEW = {'front':((0,0,1.72),0,11,(800,900)),'three':((0,0,1.72),36,11,(800,900)),'back':((0,0,1.72),155,11,(800,900)),'face':((0,-.95,2.70),6,3.6,(800,800)),'side':((0,-.75,2.70),52,3.8,(800,800)),'hat':((0,-.45,2.86),24,5.2,(640,680)),'eyes':((0,-1.05,2.755),0,1.75,(640,360)),'look':((0,-.2,2.05),24,9.2,(560,760)),'hand':((1.15,-.1,.62),25,3.4,(800,800))}   # what to look at, from which side, how far
cam = bpy.data.objects.new('Camera',bpy.data.cameras.new('Camera')); SC.collection.objects.link(cam); SC.camera = cam; cam.data.lens = 85
def look(v): c,a,d,s = VIEW[v]; a = math.radians(a); k = Vector((math.sin(a),-math.cos(a),.05)).normalized(); cam.location = Vector(c)+k*d; cam.rotation_euler = (-k).to_track_quat('-Z','Y').to_euler(); SC.render.resolution_x,SC.render.resolution_y = s
SC.render.engine = 'CYCLES'; SC.cycles.samples = int(os.environ.get('SAMPLES','48')); SC.cycles.use_denoising = True; SC.cycles.denoiser = 'OPENIMAGEDENOISE'; SC.view_settings.view_transform = 'AgX'; SC.view_settings.look = 'AgX - Medium High Contrast'; SC.view_settings.exposure = 0
if os.environ.get('GPU','1') == '1':
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices(); [setattr(d,'use',d.type == 'METAL') for d in p.devices]; SC.cycles.device = 'GPU'
look('three')
if ARGS:
    for v in ARGS[1:]: look(v); SC.render.filepath = os.path.abspath(f'{ARGS[0]}{v}.png'); bpy.ops.render.render(write_still=True)
else: bpy.context.preferences.filepaths.save_version = 0; bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE,'Yeti.blend'),compress=True)
print('YETI',{o.name:len(o.data.polygons) if o.type == 'MESH' else len(o.data.curves) for o in SC.collection.objects if o.type in ('MESH','CURVES')})
