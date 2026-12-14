"""Verifica sul testo effettivo dei PDF di collaudo con Poppler."""
import pathlib,json,subprocess,sys,xml.etree.ElementTree as ET
root=pathlib.Path(sys.argv[1])
esiti=json.loads((root/'esiti.json').read_text())
fuori=[]; scarse=[]; n=0
for caso in esiti:
 for doc in caso['risultati']:
  nome=doc['pdf']
  xml=subprocess.check_output(['pdftotext','-bbox',str(root/nome),'-'])
  pages=ET.fromstring(xml).findall('.//{*}page')
  assert len(pages)==doc['pagine'],nome
  for i,p in enumerate(pages,1):
   n+=1
   w,h=float(p.get('width')),float(p.get('height'))
   words=p.findall('{*}word')
   if len(words)<8:scarse.append([nome,i,len(words)])
   for v in words:
    if min(float(v.get('xMin')),float(v.get('yMin')),w-float(v.get('xMax')),h-float(v.get('yMax')))<-1:
     fuori.append([nome,i,v.text])
(root/'margini.json').write_text(json.dumps(dict(pagine=n,fuoriPagina=fuori,pagineConPocoTesto=scarse),ensure_ascii=False,indent=2))
print(n,len(fuori),len(scarse),fuori[:4])
