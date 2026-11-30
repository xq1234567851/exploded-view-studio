# Blender headless bake: high-freq procedural detail -> UV + normal/rough maps.
# Core bake_detail authored by GLM-5.3; wrapper + fixes (NormalMap wiring via
# TexImage, cycles.samples) by reviewer. Run:
#   blender --background --python tools/bake_detail.py -- <input.glb> <outdir>
import bpy, os, sys
from math import radians


def _auto_device():
    sc = bpy.context.scene
    try:
        p = bpy.context.preferences.addons['cycles'].preferences
        p.get_devices()
        for t in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL'):
            if any(d.type == t for d in p.devices):
                p.compute_device_type = t
                sc.cycles.device = 'GPU'
                break
        else:
            sc.cycles.device = 'CPU'
    except Exception:
        sc.cycles.device = 'CPU'


def bake_detail(objs, outdir, res=1024):
    os.makedirs(outdir, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 16
    _auto_device()
    for ob in objs:
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=radians(66), island_margin=0.02)
        bpy.ops.object.mode_set(mode='OBJECT')
        if not ob.material_slots:
            ob.data.materials.append(bpy.data.materials.new(name=f'{ob.name}_mat'))
        mats = [s.material for s in ob.material_slots if s.material]
        im_n = bpy.data.images.new(f'{ob.name}_normal', res, res)
        im_r = bpy.data.images.new(f'{ob.name}_rough', res, res)
        info = []
        for m in mats:
            m.use_nodes = True
            nt = m.node_tree
            bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
            nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 12.0
            vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 35.0
            mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'FLOAT'
            nt.links.new(nz.outputs['Fac'], mx.inputs['A'])
            nt.links.new(vo.outputs['Distance'], mx.inputs['B'])
            bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.5
            nt.links.new(mx.outputs['Result'], bp.inputs['Height'])
            nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
            mr = nt.nodes.new('ShaderNodeMapRange')
            mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = 0.35, 0.9
            nt.links.new(vo.outputs['Distance'], mr.inputs['Value'])
            nt.links.new(mr.outputs['Result'], bsdf.inputs['Roughness'])
            tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = im_n
            tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = im_r
            info.append((nt, bsdf, (nz, vo, mx, bp, mr), tn, tr))
        for kind in ('NORMAL', 'ROUGHNESS'):
            for nt, _, _, tn, tr in info:
                nt.nodes.active = tn if kind == 'NORMAL' else tr
            kw = dict(type=kind, use_clear=True, margin=4)
            if kind == 'NORMAL':
                kw.update(normal_space='TANGENT', normal_r='POS_X', normal_g='POS_Y', normal_b='POS_Z')
            bpy.ops.object.bake(**kw)
        for nt, bsdf, srcs, tn, tr in info:
            for n in srcs:
                nt.nodes.remove(n)
            im_n.colorspace_settings.name = 'Non-Color'
            nm = nt.nodes.new('ShaderNodeNormalMap')
            nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
            nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
            im_r.colorspace_settings.name = 'Non-Color'
            nt.links.new(tr.outputs['Color'], bsdf.inputs['Roughness'])
        for img, tag in ((im_n, 'normal'), (im_r, 'rough')):
            img.filepath_raw = os.path.join(outdir, f'{ob.name}_{tag}.png')
            img.file_format = 'PNG'
            img.save()


def main():
    argv = sys.argv
    args = argv[argv.index('--') + 1:] if '--' in argv else []
    if len(args) < 2:
        print('usage: blender --background --python tools/bake_detail.py -- <input.glb> <outdir>')
        sys.exit(2)
    src, outdir = args[0], args[1]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    bake_detail(objs, outdir)
    bpy.ops.export_scene.gltf(filepath=os.path.join(outdir, 'baked.glb'), export_format='GLB')
    print(f'bake_detail: {len(objs)} meshes -> {outdir}')


main()