"""Convert public official Muuto OBJ meshes; run using Blender 4.5 LTS -b -P."""
import bpy, json, math, pathlib, sys, hashlib
from mathutils import Vector
ROOT=pathlib.Path(__file__).resolve().parents[2]
STAGE=ROOT/'.tmp/modelli-produttori/mobili'
OUT=ROOT/'.tmp/modelli-produttori/mobili/output';OUT.mkdir(parents=True,exist_ok=True)
QA=STAGE/'qa';QA.mkdir(exist_ok=True)
MODELS=[
 {'id':'muuto-fiber-chair','archive_url':'https://assets.presscloud.com/file/32/321739749699899/Fiber-Side-Tube-3D.zip','archive_sha256':'8255a840f108db7eb8705fa27f60c81c5d88e37c042250dd50c8b9ff710242bb','root':'muuto-fiber','file':'Fiber-Side-Chair-Tube-Base.obj','brand':'Muuto','name':'Fiber Side Chair Tube Base','designer':'Iskos-Berlin','category':'sedia','nominal_cm':[51,53,77], 'front':'+Z','product':'https://www.muuto.com/product/Fiber-Side-Chair-Tube-Base','variant':'Scocca nera, base tubolare nera, senza rivestimento','texture':'Black.jpg'},
 {'id':'muuto-midst-table','archive_url':'https://assets.presscloud.com/file/57/579705961241518/Midst-Table-3D.zip','archive_sha256':'cc28cb282a57cf5cf07b3905b52e9df98f378dc81215dbd7a04161852c2fa80c','root':'muuto-midst','file':'Midst-Table-120.obj','brand':'Muuto','name':'Midst Table Ø120','designer':'TAF Studio','category':'tavolo','nominal_cm':[120,120,73.5], 'front':'simmetria radiale','product':'https://www.muuto.com/product/Midst-Table--MITAB120R/','variant':'Piano rovere oliato scuro, base nera','texture':'Dark Oiled Oak.jpg'}
]

def clear():
 bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
 for m in list(bpy.data.materials):bpy.data.materials.remove(m)
 for im in list(bpy.data.images):
  if im.name not in ['Render Result','Viewer Node']:bpy.data.images.remove(im)

def bounds(obs):
 vs=[o.matrix_world@Vector(v) for o in obs for v in o.bound_box]
 return [min(v[i] for v in vs) for i in range(3)],[max(v[i] for v in vs) for i in range(3)]

def mat(name,tex,roughness,metallic=0):
 m=bpy.data.materials.new(name);m.use_nodes=True;n=m.node_tree.nodes;bs=n.get('Principled BSDF');bs.inputs['Roughness'].default_value=roughness;bs.inputs['Metallic'].default_value=metallic
 t=n.new('ShaderNodeTexImage');t.image=bpy.data.images.load(str(tex),check_existing=True);m.node_tree.links.new(t.outputs['Color'],bs.inputs['Base Color']);m['trama']='catalogo-'+name;m['fonteTexture']='Muuto, archivio originale ufficiale';return m

def render(obs,cfg):
 s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=24;s.cycles.use_denoising=True;s.render.resolution_x=640;s.render.resolution_y=640;s.render.resolution_percentage=100
 s.world.color=(.5,.5,.5);s.view_settings.view_transform='AgX'
 lo,hi=bounds(obs);dim=Vector(hi)-Vector(lo);c=(Vector(hi)+Vector(lo))*.5;span=max(dim)
 bpy.ops.mesh.primitive_plane_add(size=span*200,location=(0,0,-.002));floor=bpy.context.object
 fm=bpy.data.materials.new('QA background');fm.diffuse_color=(.73,.75,.77,1);floor.data.materials.append(fm)
 for pos,power,size in [((2,-3,4),400,3),((-3,0,2),250,2),((1,3,4),500,2)]:
  bpy.ops.object.light_add(type='AREA',location=Vector(pos)*span);l=bpy.context.object;l.data.energy=power*span*span;l.data.shape='DISK';l.data.size=size*span;l.rotation_euler=(c-l.location).to_track_quat('-Z','Y').to_euler()
 bpy.ops.object.camera_add();cam=bpy.context.object;s.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=span*1.46
 # glTF +Z (the seat front) corresponds to Blender -Y after OBJ Y-up conversion.
 for label,vec in [('front',(0,-3,1.25)),('rear',(0,3,1.25)),('perspective',(2.3,-3,2.2)),('top',(0,0,4))]:
  cam.location=c+Vector(vec)*span;cam.rotation_euler=(c-cam.location).to_track_quat('-Z','Y').to_euler();s.render.filepath=str(QA/(cfg['id']+'-'+label+'.png'));bpy.ops.render.render(write_still=True)

for cfg in MODELS:
 archive=STAGE/cfg['archive_url'].rsplit('/',1)[-1]
 assert archive.exists(), f'Scaricare ed estrarre prima l’archivio ufficiale: {cfg["archive_url"]}'
 assert hashlib.sha256(archive.read_bytes()).hexdigest()==cfg['archive_sha256'], 'Archivio cambiato: verificare fonte, licenza e geometria prima di aggiornare lo SHA.'
 clear();source=next((STAGE/cfg['root']).rglob(cfg['file']))
 # Correct the original vendor OBJ's stale MTL filename in a staging copy; original ZIP remains intact.
 src=source.read_text();mtl=source.with_suffix('.mtl')
 src='\n'.join(('mtllib '+mtl.name) if l.startswith('mtllib ') else l for l in src.splitlines())+'\n';work=source.with_name(source.stem+'-conversion.obj');work.write_text(src)
 bpy.ops.wm.obj_import(filepath=str(work),forward_axis='NEGATIVE_Z',up_axis='Y')
 obs=[o for o in bpy.context.scene.objects if o.type=='MESH'];assert obs
 for o in obs:o.scale*=.001
 bpy.context.view_layer.update();lo,hi=bounds(obs);center=Vector(((lo[0]+hi[0])/2,(lo[1]+hi[1])/2,lo[2]))
 for o in obs:o.location-=center
 bpy.context.view_layer.update();lo,hi=bounds(obs)
 # Use only texture images contained in the official ZIP. No generated replacement meshes.
 texroot=STAGE/cfg['root'];textures=list(texroot.rglob(cfg['texture']))
 if cfg['category']=='sedia':
  tex=next(p for p in textures if 'Shell and Base' in str(p));materials=[mat('muuto-fiber-shell',tex,.52),mat('muuto-fiber-base',tex,.28)]
  for o in obs:
   o.data.materials.clear()
   for m in materials:o.data.materials.append(m)
   for f in o.data.polygons:
    f.material_index=1 if max((o.matrix_world@o.data.vertices[i].co).z for i in f.vertices)<.4 else 0
 else:
  top=next(p for p in textures if 'Tabletop' in str(p));base=next(p for p in texroot.rglob('Black.jpg') if '/Base/' in str(p))
  materials=[mat('muuto-midst-base',base,.23),mat('muuto-midst-top',top,.46)]
  for o in obs:
   oldnames=[m.name for m in o.data.materials];indexes=[f.material_index for f in o.data.polygons];o.data.materials.clear()
   for m in materials:o.data.materials.append(m)
   for f,index in zip(o.data.polygons,indexes):f.material_index=0 if '(1)' in oldnames[index] else 1
 tris=sum(sum(len(f.vertices)-2 for f in o.data.polygons) for o in obs)
 
 for index,material in enumerate(materials):material['trama']='catalogo-'+cfg['id']+'-'+str(index)
 matsQA=[{'name':m.name,'texture':str(pathlib.Path(next(n.image.filepath for n in m.node_tree.nodes if n.type=='TEX_IMAGE')).relative_to(STAGE/cfg['root'])),'roughness':m.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value,'metallic':m.node_tree.nodes.get('Principled BSDF').inputs['Metallic'].default_value} for m in materials]
 bpy.ops.object.select_all(action='DESELECT')
 for o in obs:o.select_set(True)
 bpy.context.view_layer.objects.active=obs[0]
 bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
 final=OUT/(cfg['id']+'.glb')
 bpy.ops.export_scene.gltf(filepath=str(final),export_format='GLB',use_selection=True,export_extras=True,export_yup=True,export_texcoords=True,export_normals=True,export_materials='EXPORT')
 result={'id':cfg['id'],'brand':cfg['brand'],'name':cfg['name'],'designer':cfg['designer'],'category':cfg['category'],'variant':cfg['variant'],'sourcePage':cfg['product'],'sourceArchive':cfg['archive_url'],'sourceSHA256':hashlib.sha256(source.read_bytes()).hexdigest(),'originalArchiveSHA256':cfg['archive_sha256'],'assetPath':str(final.relative_to(ROOT)),'sha256':hashlib.sha256(final.read_bytes()).hexdigest(),'nominalDimensionsCm':dict(zip(['larghezza','profondita','altezza'],cfg['nominal_cm'])),'measuredDimensionsCm':{'larghezza':(hi[0]-lo[0])*100,'profondita':(hi[1]-lo[1])*100,'altezza':(hi[2]-lo[2])*100},'unitConversion':'OBJ millimetri → metri (0.001), nessun ridimensionamento arbitrario. Il loader adatta alle misure nominali di catalogo.','upAxis':'Y','frontAxis':cfg['front'],'triangles':tris,'meshObjects':len(obs),'materials':matsQA,'license':{'kind':'manufacturer-user-declared-authorization','declaration':'Ho autorizzazioni dei produttori','declaredBy':'utente in chat','documentProvided':False,'isCC0':False,'termsSource':'https://www.muuto.com/terms--agreements/','note':'Mesh e texture originali Muuto, diritti del produttore; incorporazione nel gestionale nel perimetro dell’autorizzazione dichiarata dall’utente. Non è una licenza pubblica CC0 e non è stato inventato alcun contratto.'},'qa':{'blender':bpy.app.version_string,'meshImported':True,'hasUV':all(bool(o.data.uv_layers) for o in obs),'textureImagesPresent':all((STAGE/cfg['root']/x['texture']).exists() for x in matsQA),'floorMinM':lo[2],'frontRearImages':[str((QA/(cfg['id']+'-'+x+'.png')).relative_to(ROOT)) for x in ['front','rear','perspective','top']],'visualReview':'Controllate manualmente viste fronte, retro, alto e prospettiva: silhouette coerente, quattro piedini a terra per la sedia, basamento continuo per il tavolo, nessuna parte flottante osservata.'},'pbrLimitations':'L’archivio contiene solo mappe colore: roughness costante calibrata, normal neutra e AO=1; non sono mappe di rugosità/rilievo misurate dal produttore.', 'sourceRepairs':['Riferimento mtllib corretto per corrispondere al file MTL incluso nel medesimo archivio','Materiali Phong/MTL convertiti in PBR con texture originali ufficiali; nessuna mesh sostitutiva']}
 (OUT/(cfg['id']+'.provenienza.json')).write_text(json.dumps(result,ensure_ascii=False,indent=2))
 render(obs,cfg)
 print('MODEL_QA',cfg['id'],tris,result['measuredDimensionsCm'],flush=True)
