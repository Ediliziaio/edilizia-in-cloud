# Blender4.5 LTS, input originali alle URL indicate nelle provenienze. Eseguire dalla root del repository.
import bpy, bmesh, json, math, hashlib
from pathlib import Path
from mathutils import Vector
root=Path.cwd(); base=root/'.tmp/modelli-produttori/bagno'; final=root/'public/planimetrie/modelli'; preview=final/'anteprime'
# All meshes below are official CAD surfaces; no generated approximations.
def setup():bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name,color,rough=.18,metal=0):
 m=bpy.data.materials.new(name);m.use_nodes=True;n=m.node_tree.nodes.get('Principled BSDF');n.inputs['Base Color'].default_value=(*color,1);n.inputs['Roughness'].default_value=rough;n.inputs['Metallic'].default_value=metal;m['tintaModificabile']=False;return m
def bounds(meshes):
 c=[o.matrix_world@Vector(v)for o in meshes for v in o.bound_box];return [min(v[i]for v in c)for i in range(3)],[max(v[i]for v in c)for i in range(3)]
def aim(o,p):o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
def export(id,source,scale,physical,notes,source_url,product_url,license_url):
 meshes=[o for o in bpy.context.scene.objects if o.type=='MESH'];mn,mx=bounds(meshes)
 for o in meshes:
  for v in o.data.vertices:v.co=Vector(((v.co.x-(mn[0]+mx[0])/2)*scale,(v.co.y-(mn[1]+mx[1])/2)*scale,(v.co.z-mn[2])*scale))
  o.data.update()
 bpy.context.view_layer.update();mn,mx=bounds(meshes)
 # Smooth CAD shells keep authored custom normals; triangulate without changing silhouette.
 for o in meshes:
  for f in o.data.polygons:f.use_smooth=True
  o.select_set(True)
 path=final/(id+'.glb');bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,export_extras=True,export_yup=True)
 bmstats=[]
 for o in meshes:
  bm=bmesh.new();bm.from_mesh(o.data);bmstats.append({'nome':o.name,'vertici':len(bm.verts),'triangoli':sum(len(f.verts)-2 for f in bm.faces),'bordiAperti':sum(e.is_boundary for e in bm.edges),'normaliFinite':all(math.isfinite(c)for f in bm.faces for c in f.normal)});bm.free()
 prov={'id':id,'fonte':product_url,'download':source_url,'fileSorgente':source.name,'sha256Sorgente':hashlib.sha256(source.read_bytes()).hexdigest(),'sha256GLB':hashlib.sha256(path.read_bytes()).hexdigest(),'licenza':'Proprietaria del produttore; non CC0','condizioniURL':license_url,'autorizzazione':'Redistribuzione nel gestionale autorizzata dal produttore secondo dichiarazione dell’utente in chat il 30/11/2026. Nessun documento privato inventato o allegato.','verificataIl':'2026-11-30','generazioneAI':False,'costoProvider':0,'dimensioniCatalogoCm':physical,'dimensioniMeshMetri':[mx[i]-mn[i]for i in [0,1,2]],'unitaSorgente':'millimetri'if scale==.001 else'metri','minimoZ':mn[2],'mesh':bmstats,'materiali':[m.name for m in bpy.data.materials if m.users],'note':notes}
 (final/(id+'.provenienza.json')).write_text(json.dumps(prov,ensure_ascii=False,indent=2)+'\n')
 scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=20;scene.cycles.use_denoising=True;scene.render.resolution_x=640;scene.render.resolution_y=640;scene.render.resolution_percentage=100;scene.render.image_settings.file_format='PNG';scene.world=bpy.data.worlds.new('Studio');scene.world.use_nodes=True;scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.74,.77,.8,1);scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.45
 bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.003));bpy.context.object.data.materials.append(mat('Fondale',(.7,.73,.75),.8))
 size=max(mx[0]-mn[0],mx[1]-mn[1],mx[2]-mn[2]);height=(mx[2]-mn[2])/2
 for loc,power in [((2,-2,3),400),((-2,1,2),250)]:
  bpy.ops.object.light_add(type='AREA',location=loc);o=bpy.context.object;o.data.energy=power;o.data.shape='DISK';o.data.size=3;aim(o,(0,0,height))
 bpy.ops.object.camera_add();camera=bpy.context.object;scene.camera=camera;camera.data.type='ORTHO';camera.data.ortho_scale=size*1.4
 for name,loc in [('frontale',(2,-3,2.4)),('posteriore',(-2,3,2.1)),('pianta',(.001,0,4))]:
  camera.location=loc;aim(camera,(0,0,height));scene.render.filepath=str(base/(id+'-'+name+'.png'));bpy.ops.render.render(write_still=True)
 print('IMPORT_OK',id,json.dumps(prov))
setup();src=base/'kaldewei-originale/1050 - higher Resolution(300).obj';bpy.ops.wm.obj_import(filepath=str(src),forward_axis='Y',up_axis='Z');m=mat('Kaldewei acciaio smaltato bianco',(.94,.94,.925),.18)
for o in bpy.context.scene.objects:
 if o.type=='MESH':o.data.materials.clear();o.data.materials.append(m)
export('kaldewei-oyo-duo',src,.001,{'larghezza':163,'profondita':77,'altezza':58},'Modello ufficiale 1050: vasca1630×770×580mm;439mm indica profondità interna inclusa piletta, non altezza. Mesh CAD priva di UV e texture; finitura smalto bianco impostata esplicitamente, senza mappe inventate. Ingombro CAD differisce dal nominale di0,24mm per tassellazione.','https://www.kaldewei.de/produkte/badewannen/detail?tx_wkkaldeweiproducts_product%5Baction%5D=download&tx_wkkaldeweiproducts_product%5BarticlegroupUid%5D=8867&tx_wkkaldeweiproducts_product%5Bcontroller%5D=Product&tx_wkkaldeweiproducts_product%5BdownloadType%5D=bim&tx_wkkaldeweiproducts_product%5Bmodellnr%5D=1050-4034&tx_wkkaldeweiproducts_product%5BparentArticleUid%5D=0&type=1652&cHash=251d0dbca20b1c5d92b0068a8a403d24','https://www.kaldewei.de/produkte/badewannen/detail/product/meisterstueck-oyo-duo/','https://www.kaldewei.de/professionals/3d-und-bim-dateien/')
# Il DXF ufficiale usa esclusivamente polifacce: lettura dei vertici/indici, senza ricostruzioni approssimate.
def leggi_polifacce_dxf(path):
 lines=path.read_text().splitlines(); pairs=[(int(lines[i].strip()),lines[i+1].strip()) for i in range(0,len(lines)-1,2)]; entities=[]; current=None
 for code,value in pairs:
  if code==0:
   if current:entities.append(current)
   current={'kind':value,'data':{}}
  elif current:current['data'].setdefault(code,[]).append(value)
 result=[];group=None
 for entity in entities:
  data=entity['data'];kind=entity['kind']
  if kind=='POLYLINE':group={'name':data.get(8,['body'])[0],'verts':[],'faces':[]};result.append(group)
  elif kind=='VERTEX' and group:
   flags=int(data.get(70,['0'])[0])
   if flags&128 and not flags&64:group['faces'].append([abs(int(data[k][0]))-1 for k in [71,72,73,74] if k in data and int(data[k][0])])
   else:group['verts'].append([float(data.get(k,['0'])[0]) for k in [10,20,30]])
  elif kind=='SEQEND':group=None
 for group in result:
  if not all(0<=i<len(group['verts']) for face in group['faces'] for i in face):raise ValueError('Indice DXF fuori geometria')
 return result
setup();parts=leggi_polifacce_dxf(base/'BE3C_Air_7350.dxf');white=mat('Bette smalto titanio bianco',(.94,.94,.925),.18);chrome=mat('Bette scarico cromato',(.64,.67,.69),.23,.95);black=mat('Bette supporto scarico',(.05,.05,.05),.7)
for i,p in enumerate(parts):
 mesh=bpy.data.meshes.new(p['name']);mesh.from_pydata(p['verts'],[],p['faces']);mesh.update();o=bpy.data.objects.new(p['name'],mesh);bpy.context.collection.objects.link(o);o.data.materials.append(white if i==1 else chrome if i==0 else black)
 bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(mesh);bm.free()
export('bette-air',base/'BE3C_Air_7350.dxf',1,{'larghezza':90,'profondita':90,'altezza':6.24},'Piatto doccia BetteAir7350 nominale900×900mm con geometria scarico originale, non box doccia completo. Altezza CAD6,24cm include lo scarico da incassare nel pavimento; la sola superficie superiore non coincide col fondo dell’insieme. Polifacce DXF originali mantenute; normali ricalcolate per le superfici. Finiture smalto bianco/cromo/supporto scuro impostate esplicitamente; nessuna texture sorgente presente.','https://content.my-bette.com/produkt_downloads/BetteAir-515536/BetteAir-900-900-mm-515201/BE3C_Air_7350.dxf','https://www.my-bette.com/en/product/shower-trays-and-shower-areas/betteair','https://www.my-bette.com/en/agb')
