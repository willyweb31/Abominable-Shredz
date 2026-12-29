# Packs blender/Glacier-Mobile.glb into web/glacier.js, the park rider the game loads.
# The iOS app opens the game from file://, where a page cannot fetch a .glb, so the model ships as a script.
#   /Applications/Blender.app/Contents/MacOS/Blender --background --disable-autoexec --python blender/pack.py
# Each part keeps its place at rest, scaled to the game's legs. Its slot says which Customize color it wears.
import bpy, base64, json, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SCALE = .275/.38572   # the game's thigh over the model's
BONES = ['Spine','Head','Hem','Pass','Arm.L','Elbow.L','Hand.L','Arm.R','Elbow.R','Hand.R','Thigh.L','Shin.L','Boot.L','Thigh.R','Shin.R','Boot.R']

def slot(material, bone):
    if bone == 'Root': return None   # the board: the game draws its own, so every board and graphic still works
    head, boot = bone == 'Head', bone.startswith('Boot')
    return {'01':'jacket', '02':'helmet' if head else 'boot' if boot else 'grey', '03':'gaiter' if head else 'panel', '04':'helmet' if head else 'grey',
            '05':'pants', '06':'patch', '07':'black', '08':'stitch', '09':'thread', '10':'dark', '11':'metal', '12':'black', '13':'glove', 'Pa':'pass', 'Sm':'lens'}[material[:2]]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE,'Glacier-Mobile.glb'))
scene = bpy.context.scene
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
used = set(m for m in (mod.object for o in bpy.data.objects for mod in o.modifiers) if m)
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers)]

# Soft shade in the creases and under the layers.
scene.render.engine = 'CYCLES'; scene.cycles.samples = 64
world = bpy.data.worlds.new('sky'); scene.world = world; world.light_settings.distance = .11
for o in bpy.data.objects: o.hide_render = o not in meshes; o.select_set(False)
for o in meshes:
    a = o.data.color_attributes.new('ao','FLOAT_COLOR','POINT'); o.data.color_attributes.active_color = a
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.bake(type='AO',target='VERTEX_COLORS'); o.select_set(False)

turn = lambda p: np.stack([p[:,0],p[:,2],-p[:,1]],1)   # Blender is z up, the game y up
parts = {}
for o in meshes:
    me = o.data; n = len(me.vertices); M = np.array(o.matrix_world)
    co = np.empty(n*3); me.vertices.foreach_get('co',co); co = turn(co.reshape(-1,3)@M[:3,:3].T+M[:3,3])*SCALE
    ln = np.empty(len(me.loops)*3); me.corner_normals.foreach_get('vector',ln); lv = np.empty(len(me.loops),int); me.loops.foreach_get('vertex_index',lv)
    no = np.zeros((n,3)); np.add.at(no,lv,ln.reshape(-1,3)@M[:3,:3].T); no = turn(no/np.maximum(np.linalg.norm(no,axis=1,keepdims=True),1e-9))
    ao = np.empty(n*4); me.color_attributes['ao'].data.foreach_get('color',ao); ao = ao.reshape(-1,4)[:,0]
    uv = me.uv_layers.active; uvs = np.zeros((n,2))
    if uv: 
        for l in me.loops: uvs[l.vertex_index] = uv.data[l.index].uv
    names = [g.name for g in o.vertex_groups]; bind = []
    for v in me.vertices:
        g = sorted(((x.weight,names[x.group]) for x in v.groups if x.weight > 0),reverse=True)[:2]
        bind.append((g[0][1],g[-1][1],g[0][0]/sum(w for w,_ in g)))
    me.calc_loop_triangles()
    for t in me.loop_triangles:
        q = list(t.vertices); s = slot(me.materials[t.material_index].name,bind[q[0]][0])
        if s is None: continue
        part = parts.setdefault(s,{'at':{},'v':[],'i':[]})
        for i in q:
            k = part['at'].get((o.name,i))
            if k is None: k = part['at'][(o.name,i)] = len(part['v']); part['v'].append((*co[i],*no[i],ao[i],BONES.index(bind[i][0]),BONES.index(bind[i][1]),bind[i][2],*uvs[i]))
            part['i'].append(k)

every = np.concatenate([np.array(p['v'])[:,:3] for p in parts.values()]); lo, hi = every.min(0), every.max(0)
data, out, tris = b'', [], 0
for s,p in sorted(parts.items()):
    v = np.array(p['v']); assert len(v) < 65536; tris += len(p['i'])//3
    # 16-bit places and corners come first so they stay aligned, then one byte each for the rest.
    chunk = np.round((v[:,:3]-lo)/(hi-lo)*65535).astype('<u2').tobytes()+np.array(p['i'],'<u2').tobytes()
    chunk += np.round(v[:,3:6]*127).astype('i1').tobytes()+np.round(np.clip(v[:,6],0,1)*255).astype('u1').tobytes()+v[:,7:9].astype('u1').tobytes()+np.round(v[:,9]*255).astype('u1').tobytes()
    if len(chunk)%2: chunk += b'\0'
    data += chunk; entry = {'slot':s,'v':len(v),'i':len(p['i'])}
    if s == 'pass': entry['uv'] = np.round(v[:,10:12],3).flatten().tolist()
    out.append(entry); print('PART',s,len(v),len(p['i'])//3,'shade',v[:,6].min().round(2),v[:,6].mean().round(2))
joints = {b:(turn(np.array([rig.matrix_world@rig.data.bones[b].head_local]))[0]*SCALE).round(5).tolist() for b in BONES}
info = {'joints':joints,'lo':lo.round(6).tolist(),'hi':hi.round(6).tolist(),'parts':out}
path = os.path.join(HERE,'..','web','glacier.js')
with open(path,'w') as f:
    f.write('// Made by blender/pack.py from blender/Glacier-Mobile.glb. Do not edit by hand.\nwindow.Glacier = '+json.dumps(info,separators=(',',':'))[:-1]+',"data":"'+base64.b64encode(data).decode()+'"};\n')
print('PACKED',tris,'triangles',os.path.getsize(path),'bytes',json.dumps(joints))
