"""Dopo converti-modelli-muuto.py: Pillow per anteprime JPEG e canali PBR neutri documentati."""
from PIL import Image
import json, pathlib, shutil, struct
ROOT=pathlib.Path(__file__).resolve().parents[2]
p=ROOT/pathlib.Path('.tmp/modelli-produttori/mobili/output');s=ROOT/pathlib.Path('.tmp/modelli-produttori/mobili');textures=p/'pbr';textures.mkdir(exist_ok=True)
results=[]
for n in ['muuto-fiber-chair','muuto-midst-table']:
 meta=json.loads((p/(n+'.provenienza.json')).read_text());sourceRoot=(s/('muuto-fiber' if 'fiber' in n else 'muuto-midst')).resolve();im=Image.open(s/'qa'/(n+'-perspective.png'));im.convert('RGB').save(p/(n+'.jpg'),quality=88)
 for i,m in enumerate(meta['materials']):
  source=pathlib.Path(m['texture']);source=source if source.is_absolute() else sourceRoot/source;target='catalogo-'+n+'-'+str(i);shutil.copy2(source,textures/(target+'-colore.jpg'));Image.new('RGB',(4,4),(128,128,255)).save(textures/(target+'-normale.jpg'),quality=100,subsampling=0);Image.new('RGB',(4,4),(255,255,0)).save(textures/(target+'-rugosita.png'))
  m['texture']=str(source.relative_to(sourceRoot));m['trama']=target
 meta['qa']['frontRearImages']=[str(pathlib.Path(v).relative_to(ROOT)) if pathlib.Path(v).is_absolute() else v for v in meta['qa']['frontRearImages']]
 meta['qa']['visualReview']='Controllate manualmente viste fronte, retro, alto e prospettiva: silhouette coerente, quattro piedini a terra per la sedia, basamento continuo per il tavolo, nessuna parte flottante osservata.'
 meta['pbrLimitations']='Archivi originali con sole mappe colore. Roughness costante calibrata nei materiali, normal neutra e AO=1 nelle mappe ausiliarie; nessuna mappa di rugosità/rilievo misurata dal produttore.'
 b=(p/(n+'.glb')).read_bytes();length,kind=struct.unpack_from('<II',b,12);g=json.loads(b[20:20+length]);meta['qa']['exportValidation']={'magic':b[:4].decode(),'gltfVersion':g['asset']['version'],'bufferEmbedded':len(g.get('buffers',[]))==1 and 'uri' not in g['buffers'][0],'materialsTrama':[m.get('extras',{}).get('trama') for m in g['materials']],'uvAccessors':all('TEXCOORD_0' in pr['attributes'] for mesh in g['meshes'] for pr in mesh['primitives']),'imagesEmbedded':all('bufferView' in i for i in g.get('images',[]))}
 assert meta['qa']['exportValidation']['uvAccessors'] and meta['qa']['exportValidation']['imagesEmbedded']
 assert meta['qa']['exportValidation']['materialsTrama']==['catalogo-'+n+'-'+str(i) for i in range(2)]
 (p/(n+'.provenienza.json')).write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n');results.append(meta)
(s/'exportmanifest.json').write_text(json.dumps({'checkedAt':'2026-11-30','models':results,'deferred':[{'id':n,'status':'waiting-for-manufacturer-professional-access-or-original-files','meshDownloaded':False,'userDecision':'Completa quelli accessibili, gli altri dopo'} for n in ['poliform-saint-germain','poliform-westside-tavolino','poliform-symphony']]},ensure_ascii=False,indent=2)+'\n')
print(json.dumps([{'id':m['id'],'triangles':m['triangles'],'uv':m['qa']['exportValidation']['uvAccessors'],'trame':m['qa']['exportValidation']['materialsTrama']} for m in results],ensure_ascii=False,indent=2))
