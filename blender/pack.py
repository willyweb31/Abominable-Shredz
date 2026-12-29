# Packs the rider's models into scripts the game loads.
#   Glacier-Mobile.glb  -> web/glacier.js         the starting outfit, always loaded
#   Glacier-Skins.blend -> web/skins/<piece>.js   every other piece, loaded when someone wears it
# The iOS app opens the game from file://, where a page cannot fetch a .glb, so the models ship as scripts.
#   /Applications/Blender.app/Contents/MacOS/Blender --background --disable-autoexec --python blender/pack.py [-- piece ...]
# Every part keeps its place at rest, scaled to the game's legs. Its slot names what it is made of; web/index.html picks the color.
import bpy, base64, json, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); WEB = os.path.join(HERE,'..','web')
ONLY = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
SCALE = .275/.38572   # the game's thigh over the model's
BONES = ['Spine','Head','Hem','Pass','Arm.L','Elbow.L','Hand.L','Arm.R','Elbow.R','Hand.R','Thigh.L','Shin.L','Boot.L','Thigh.R','Shin.R','Boot.R']
SLOTS = {'01':'jacket','02':'grey','03':'panel','04':'knit','05':'pants','06':'patch','07':'black','08':'stitch','09':'thread','10':'dark','11':'metal','12':'black','13':'glove','Pa':'pass','Sm':'lens'}
# Collection -> file, and roughly how many triangles it may use.
PIECES = {'Mountain shell':('shell',11000),'Plain':('plain',10000),'Racing stripes':('racing',1800),'Jacked':('jacked',8500),'Outlaw':('outlaw',11500),'Captain':('captain',14500),'Jacked trousers':('trousers',7500),'Jeans':('jeans',5000),'Breeches':('breeches',4800),
    'Helmet':('helmet',7000),'Hood':('hood',5000),'Summit beanie':('summit',8000),'Sweatband':('sweatband',5500),'Cowboy hat':('cowboy',7000),'Pirate hat':('pirate',11500),'Backpack':('backpack',5500),'Patrol pack':('patrol',6200)}
turn = lambda p: np.stack([p[:,0],p[:,2],-p[:,1]],1)   # Blender is z up, the game y up

def loose(me, co):   # which connected bit each vertex belongs to
    par = list(range(len(co))); seen = {}
    def f(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for i,p in enumerate(map(tuple,np.round(co,4))):
        if p in seen: par[f(i)] = f(seen[p])
        else: seen[p] = i
    for e in me.edges: par[f(e.vertices[0])] = f(e.vertices[1])
    return np.array([f(i) for i in range(len(co))])
def shade(meshes):   # soft shade in the creases and under the layers
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 48
    w = bpy.data.worlds.new('sky'); s.world = w; w.light_settings.distance = .11
    for o in bpy.data.objects: o.hide_render = o not in meshes; o.select_set(False)
    for o in meshes:
        a = o.data.color_attributes.new('ao','FLOAT_COLOR','POINT'); o.data.color_attributes.active_color = a
        bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.bake(type='AO',target='VERTEX_COLORS'); o.select_set(False)
def read(o, name):   # name(material, bone, low, high, object) gives (piece, slot) for each connected bit, or None to leave it out
    me = o.data; n = len(me.vertices); M = np.array(o.matrix_world); raw = np.empty(n*3); me.vertices.foreach_get('co',raw); raw = raw.reshape(-1,3)@M[:3,:3].T+M[:3,3]
    ln = np.empty(len(me.loops)*3); me.corner_normals.foreach_get('vector',ln); lv = np.empty(len(me.loops),int); me.loops.foreach_get('vertex_index',lv)
    no = np.zeros((n,3)); np.add.at(no,lv,ln.reshape(-1,3)@M[:3,:3].T); no = turn(no/np.maximum(np.linalg.norm(no,axis=1,keepdims=True),1e-9)); co = turn(raw)*SCALE
    ao = np.empty(n*4); me.color_attributes['ao'].data.foreach_get('color',ao); ao = ao.reshape(-1,4)[:,0]
    uv = me.uv_layers.active; uvs = np.zeros((n,2))
    if uv:
        for l in me.loops: uvs[l.vertex_index] = uv.data[l.index].uv
    names = [g.name for g in o.vertex_groups]; bind = []
    for v in me.vertices:
        g = sorted(((x.weight,names[x.group]) for x in v.groups if x.weight > 0),reverse=True)[:2] or [(1,'Spine')]; bind.append((g[0][1],g[-1][1],g[0][0]/sum(w for w,_ in g)))
    bit = loose(me,raw); box = {b:(raw[bit == b].min(0),raw[bit == b].max(0)) for b in set(bit)}
    me.calc_loop_triangles()
    for t in me.loop_triangles:
        q = list(t.vertices); to = name(me.materials[t.material_index].name if me.materials else '',bind[q[0]][0],*box[bit[q[0]]],o.name)
        if to: yield to,[((o.name,i),(*co[i],*no[i],ao[i],BONES.index(bind[i][0]),BONES.index(bind[i][1]),bind[i][2],*uvs[i])) for i in q]
def write(path, head, meshes, name, extra=None):
    parts = {}
    for o in meshes:
        for to,corners in read(o,name):
            p = parts.setdefault(to,{'at':{},'v':[],'i':[]})
            for key,v in corners:
                k = p['at'].get(key)
                if k is None: k = p['at'][key] = len(p['v']); p['v'].append(v)
                p['i'].append(k)
    every = np.concatenate([np.array(p['v'])[:,:3] for p in parts.values()]); lo,hi = every.min(0),every.max(0); data,out,tris = b'',[],0
    for (piece,slot),p in sorted(parts.items()):
        v = np.array(p['v']); assert len(v) < 65536; tris += len(p['i'])//3
        # 16-bit places and corners come first so they stay aligned, then one byte each for the rest.
        c = np.round((v[:,:3]-lo)/(hi-lo)*65535).astype('<u2').tobytes()+np.array(p['i'],'<u2').tobytes()+np.round(v[:,3:6]*127).astype('i1').tobytes()+np.round(np.clip(v[:,6],0,1)*255).astype('u1').tobytes()+v[:,7:9].astype('u1').tobytes()+np.round(v[:,9]*255).astype('u1').tobytes()
        data += c+b'\0'*(len(c)%2); entry = {'piece':piece,'slot':slot,'v':len(v),'i':len(p['i'])}
        if slot == 'pass': entry['uv'] = np.round(v[:,10:12],3).flatten().tolist()
        out.append(entry)
    info = {**(extra or {}),'lo':lo.round(6).tolist(),'hi':hi.round(6).tolist(),'parts':out}
    with open(path,'w') as f: f.write('// Made by blender/pack.py. Do not edit by hand.\n'+head+json.dumps(info,separators=(',',':'))[:-1]+',"data":"'+base64.b64encode(data).decode()+'"};\n')
    print('PACKED',os.path.basename(path),tris,'triangles',os.path.getsize(path)//1024,'KB',sorted({f"{e['piece']}:{e['slot']}" for e in out}))

if not ONLY or 'glacier' in ONLY:
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.join(HERE,'Glacier-Mobile.glb'))
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); meshes = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers)]
    def starting(material, bone, low, high, _):
        s = SLOTS[material[:2]]
        if bone == 'Root': return None   # the board: the game draws its own, so every board and graphic still works
        if bone == 'Pass': return ('pass',s)
        if bone.startswith('Boot'): return ('body',{'grey':'toe','dark':'boot'}.get(s,s))
        if bone.startswith('Hand'): return ('body',s)
        if bone.startswith(('Thigh','Shin')) or s == 'pants': return ('cargo',s)
        if bone == 'Head':
            if s in ('grey','knit'): return ('beanie','helmet')
            if s == 'panel': return ('face','gaiter')
            if s == 'dark': return ('strap',s)
            return ('face' if s == 'black' and low[1] > -.18 and high[1] > .03 else 'goggles',s)
        down = bone == 'Spine' and (s in ('dark','metal') or low[2] > 1.34)
        return ('down' if down else 'hoodie','grey' if s == 'knit' else s)
    shade(meshes); joints = {b:(turn(np.array([rig.matrix_world@rig.data.bones[b].head_local]))[0]*SCALE).round(5).tolist() for b in BONES}
    write(os.path.join(WEB,'glacier.js'),'window.Glacier = ',meshes,starting,{'joints':joints})

os.makedirs(os.path.join(WEB,'skins'),exist_ok=True)
if not ONLY or ONLY != ['glacier']:
    bpy.ops.wm.open_mainfile(filepath=os.path.join(HERE,'Glacier-Skins.blend')); names = {m.name:SLOTS.get(m.name[:2],m.name.replace(' ','_')) for m in bpy.data.materials}
    for title,(key,budget) in PIECES.items():
        if ONLY and key not in ONLY: continue
        meshes = [o for o in bpy.data.collections[title].objects if o.type == 'MESH' and not o.get('preview')]
        for o in meshes:   # drop the rig and preview smoothing: the game bends these itself
            for m in list(o.modifiers):
                if m.type in ('ARMATURE','SUBSURF'): o.modifiers.remove(m)
        count = lambda o: sum(len(p.vertices)-2 for p in o.data.polygons)
        # Big simple shapes give up the most triangles; small trims keep more of theirs.
        want = {o:count(o)**.62 for o in meshes}; k = budget/sum(want.values())
        for _ in range(12): k *= budget/sum(min(count(o),max(12,want[o]*k)) for o in meshes)
        dep = bpy.context.evaluated_depsgraph_get()
        for o in meshes:
            r = min(1,max(12,want[o]*k)/max(1,count(o)))
            if r < .97: m = o.modifiers.new('Fewer','DECIMATE'); m.ratio = r
        bpy.context.view_layer.update(); dep = bpy.context.evaluated_depsgraph_get()
        for o in meshes: me = bpy.data.meshes.new_from_object(o.evaluated_get(dep),preserve_all_data_layers=True,depsgraph=dep); o.modifiers.clear(); o.data = me; me.shade_smooth()
        shade(meshes); write(os.path.join(WEB,'skins',key+'.js'),f'(window.GlacierSkins = window.GlacierSkins || {{}}).{key} = ',meshes,lambda material,bone,low,high,name: ('down' if name.startswith(('Storm hood','Hood stitch')) else key,names[material]))
