"""Bounded, offline structured DOCX and assisted flat-PDF compilation."""
import json,sys,re,io,zipfile,base64,copy
from pathlib import Path
from lxml import etree as E
import math, subprocess, pdfplumber
from collections import defaultdict
from pypdf import PdfReader, PdfWriter
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';W14='http://schemas.microsoft.com/office/word/2010/wordml'
NS={'w':W,'w14':W14}
CONTROL_CONTAINERS={f'{{{W}}}sdt',f'{{{W}}}txbxContent'}
def text(n):return ''.join(n.itertext()).strip() if n is not None else ''
def word_text(n):return ''.join(n.xpath('.//w:t/text()',namespaces=NS)).strip()
def tagval(n,path):
 e=n.find(path,NS);return e.get('{'+W+'}val','') if e is not None else ''
def inside_control(node):
 return any(ancestor.tag in CONTROL_CONTAINERS for ancestor in node.iterancestors())
def load_docx(raw):
 if len(raw)>20_000_000:raise ValueError('DOCX troppo esteso')
 z=zipfile.ZipFile(io.BytesIO(raw));entries=z.infolist()
 if len(entries)>2000 or sum(e.file_size for e in entries)>60_000_000:raise ValueError('Archivio DOCX troppo esteso dopo estrazione')
 if any(e.filename.startswith('/') or '..' in e.filename.split('/') for e in entries):raise ValueError('Percorso ZIP non consentito')
 if any(re.search(r'_xmlsignatures|vbaProject|activeX|embeddings',n,re.I) for n in z.namelist()):raise ValueError('Firma o contenuto attivo non supportato')
 rawxml=z.read('word/document.xml')
 if re.search(br'<!DOCTYPE|<!ENTITY|DDEAUTO|INCLUDETEXT|<w:altChunk',rawxml,re.I):raise ValueError('Contenuti attivi o esterni non supportati')
 root=E.fromstring(rawxml,E.XMLParser(resolve_entities=False,no_network=True,load_dtd=False))
 if root.find('.//w:documentProtection',NS) is not None:raise ValueError('Documento protetto: percorso manuale')
 if 'word/settings.xml' in z.namelist() and b'documentProtection' in z.read('word/settings.xml'):raise ValueError('Documento protetto: percorso manuale')
 return z,root

def word_parts(z,root):
 parts={'word/document.xml':root}
 for name in z.namelist():
  if re.fullmatch(r'word/(header|footer)\d*\.xml',name):
   raw=z.read(name)
   if re.search(br'<!DOCTYPE|<!ENTITY|DDEAUTO|INCLUDETEXT',raw,re.I):raise ValueError('Parte Word attiva non supportata')
   parts[name]=E.fromstring(raw,E.XMLParser(resolve_entities=False,no_network=True,load_dtd=False))
 return parts

def token_paragraphs(root,values=None):
 found=set()
 for p in root.findall('.//w:p',NS):
  nodes=p.findall('.//w:t',NS);strings=[];unsafe=[]
  for n in nodes:
   locked=inside_control(n)
   strings.append(n.text or '');unsafe.append(locked)
  joined=''.join(' ' * len(v) if unsafe[i] else v for i,v in enumerate(strings));matches=list(re.finditer(r'\{\{\s*([\w.\-]+)\s*\}\}',joined))
  for m in matches:found.add(m.group(1))
  if values is not None:
   for m in reversed(matches):
    value=values.get(m.group(1),'')
    if not value:continue
    offset=0
    for i,n in enumerate(nodes):
     v=strings[i];left=max(m.start(),offset);right=min(m.end(),offset+len(v))
     if left<right:n.text=(n.text or '')[:left-offset]+(value if left==m.start() else '')+(n.text or '')[right-offset:]
     offset+=len(v)
 return found

# Blank runs in official Word models often use Unicode ellipses, split across
# formatting runs. Replace only these explicit blanks, retaining the labels,
# clauses and run formatting. Choices and signatures still require review.
BLANK=re.compile(r'[_\.\u2026]{3,}')
def blank_blocks(root):
 paragraphs=root.findall('.//w:p',NS);index=0
 def eligible(p):
  value=word_text(p)
  return len(value)>=5 and bool(re.fullmatch(r'[\s_.\u2026]+',value)) and p.find('.//w:sdt',NS) is None and p.find('.//w:txbxContent',NS) is None and not any(a.tag in ('{'+W+'}tc','{'+W+'}sdt','{'+W+'}txbxContent') for a in p.iterancestors())
 while index<len(paragraphs):
  p=paragraphs[index]
  if not eligible(p):index+=1;continue
  group=[index];end=index+1
  while end<len(paragraphs) and eligible(paragraphs[end]) and paragraphs[end].getparent() is p.getparent():group.append(end);end+=1
  previous=p.getprevious()
  while previous is not None and not word_text(previous):previous=previous.getprevious()
  label=word_text(previous) if previous is not None else ''
  if label and len(label)>=4:
   yield {'key':f'block_{index}','label':label[-250:],'supported':True,'required':True,'type':'text','options':[],'value':'','max_length':300,'location':f'Paragrafo {index+1} · testo libero','target':{'type':'blank_block','indices':group}}
  index=end

def inline_blanks(root):
 for index,p in enumerate(root.findall('.//w:p',NS)):
  if p.find('.//w:sdt',NS) is not None or inside_control(p):continue
  cell=next((a for a in p.iterancestors() if a.tag=='{'+W+'}tc'),None)
  if cell is not None and re.fullmatch(r'[\s_.\u2026]+',word_text(cell) or ' '):continue
  joined=''.join(n.text or '' for n in p.findall('.//w:t',NS));previous=0
  for number,match in enumerate(BLANK.finditer(joined)):
   # Three ordinary punctuation dots can be prose; require a visible blank.
   if '\u2026' not in match.group() and len(match.group())<5:continue
   label=joined[previous:match.start()].strip(' \t\n:;,-')
   previous=match.end()
   if len(label)<2 or not any(c.isalpha() for c in label):continue
   yield {'key':f'inline_{index}_{number}','label':label[-250:], 'supported':True,'required':True,'type':'text','options':[],'value':'','max_length':300,'location':f'Paragrafo {index+1} · spazio da compilare {number+1}','target':{'type':'inline','index':index,'start':match.start(),'end':match.end(),'blank':match.group()}}

def replace_inline(p,target,value):
 nodes=p.findall('.//w:t',NS);strings=[n.text or '' for n in nodes]
 joined=''.join(strings)
 if joined[target['start']:target['end']]!=target['blank']:raise ValueError('Lo spazio del modello è cambiato: riconoscere nuovamente i campi')
 if target['start']>0 and joined[target['start']-1].isalnum():value=' '+value
 if target['end']<len(joined) and joined[target['end']].isalnum():value+=' '
 offset=0
 for node,original in zip(nodes,strings):
  left=max(target['start'],offset);right=min(target['end'],offset+len(original))
  if left<right:
   node.text=original[:left-offset]+(value if left==target['start'] else '')+original[right-offset:]
   if node.text and (node.text[0].isspace() or node.text[-1].isspace()):node.set('{http://www.w3.org/XML/1998/namespace}space','preserve')
  offset+=len(original)

def legacy_choices(root):
 for index,p in enumerate(root.findall('.//w:p',NS)):
  if p.find('.//w:sdt',NS) is not None or inside_control(p):continue
  joined=''.join(n.text or '' for n in p.findall('.//w:t',NS))
  marks=list(re.finditer(r'[\uf0a3\u2610\u25a1](?=\s*(?:SI|SÌ|NO)\b)',joined,re.I))
  if len(marks)!=2 or not re.search(r'\bS[IÌ]\b.*\bNO\b',joined,re.I):continue
  offset=0;safe=True
  for node in p.findall('.//w:t',NS):
   end=offset+len(node.text or '')
   if any(offset<=mark.start()<end for mark in marks):
    run=node.getparent()
    if run.tag!='{'+W+'}r' or len(run.findall('w:t',NS))!=1 or any(child.tag not in ('{'+W+'}rPr','{'+W+'}t') for child in run):
     safe=False;break
   offset=end
  if not safe:continue
  cell=next((a for a in p.iterancestors() if a.tag=='{'+W+'}tc'),None)
  previous=cell.getprevious() if cell is not None else p.getprevious()
  label=word_text(previous) if previous is not None else ''
  yield {'key':f'choice_{index}','label':(label or f'Dichiarazione SI/NO · paragrafo {index+1}')[:250],'supported':True,'required':True,'type':'checkbox','options':['true','false'],'value':'','max_length':5,'location':f'Paragrafo {index+1} · scelta dichiarativa esplicita','target':{'type':'legacy_choice','index':index,'positions':[m.start() for m in marks]}}

def replace_choice_mark(p,position,checked):
 offset=0
 for node in p.findall('.//w:t',NS):
  value=node.text or ''
  if offset<=position<offset+len(value):
   run=node.getparent()
   if run.tag!='{'+W+'}r':raise ValueError('Casella Word complessa: compilazione manuale')
   at=position-offset;parent=run.getparent();insert=parent.index(run)+1
   after=copy.deepcopy(run);target=after.find('w:t',NS);target.text=value[at+1:]
   node.text=value[:at]
   mark=E.Element('{'+W+'}r');props=E.SubElement(mark,'{'+W+'}rPr');fonts=E.SubElement(props,'{'+W+'}rFonts')
   for key in ('ascii','hAnsi','cs','eastAsia'):fonts.set('{'+W+'}'+key,'DejaVu Sans')
   E.SubElement(mark,'{'+W+'}t').text='☒' if checked else '☐'
   parent.insert(insert,mark);parent.insert(insert+1,after)
   return
  offset+=len(value)
 raise ValueError('Casella Word non più riconoscibile')

def standalone_choices(root):
 for index,p in enumerate(root.findall('.//w:p',NS)):
  if p.find('.//w:sdt',NS) is not None or inside_control(p):continue
  joined=word_text(p);marks=list(re.finditer(r'[\uf0a3\u2610\u25a1]',joined))
  if len(marks)!=1:continue
  # Keep exact text offsets, including leading whitespace, for replacement.
  joined=''.join(n.text or '' for n in p.findall('.//w:t',NS));mark=re.search(r'[\uf0a3\u2610\u25a1]',joined)
  label=re.sub(r'[\uf0a3\u2610\u25a1]','',joined).strip()
  if not any(c.isalpha() for c in label):
   cell=next((a for a in p.iterancestors() if a.tag=='{'+W+'}tc'),None)
   following=cell.getnext() if cell is not None else None
   if following is not None:label+=' '+word_text(following)
  if not any(c.isalpha() for c in label):continue
  offset=0;safe=False
  for node in p.findall('.//w:t',NS):
   end=offset+len(node.text or '')
   if offset<=mark.start()<end:
    run=node.getparent();safe=run.tag=='{'+W+'}r' and len(run.findall('w:t',NS))==1 and all(child.tag in ('{'+W+'}rPr','{'+W+'}t') for child in run);break
   offset=end
  if safe:yield {'key':f'select_{index}','label':('Seleziona casella: '+label)[:250],'supported':True,'required':True,'type':'checkbox','options':['true','false'],'value':'','max_length':5,'location':f'Paragrafo {index+1} · scelta esplicita','target':{'type':'single_choice','index':index,'position':mark.start()}}

def inspect_docx(raw):
 z,root=load_docx(raw);fields=[]
 for i,sdt in enumerate(root.findall('.//w:sdt',NS)):
  props=sdt.find('w:sdtPr',NS);content=sdt.find('w:sdtContent',NS)
  if props is None or content is None:continue
  label=tagval(props,'w:alias') or tagval(props,'w:tag') or f'Campo Word {i+1}'
  reason=''
  if props.find('w:lock',NS) is not None:reason='Campo Word protetto'
  if any(a.find('w:sdtPr/w:lock',NS) is not None for a in sdt.iterancestors('{' + W + '}sdt')):reason='Campo Word in un controllo protetto'
  if props.find('w:dataBinding',NS) is not None:reason='Campo collegato a dati esterni: percorso manuale'
  if props.find('w:picture',NS) is not None or content.find('.//w:sdt',NS) is not None:reason='Controllo complesso: percorso manuale'
  checkbox=props.find('w14:checkbox',NS) is not None
  if props.find('w:date',NS) is not None or props.find('w:comboBox',NS) is not None or props.find('w:dropDownList',NS) is not None:reason='Controllo Word data o scelta: verificare manualmente'
  fields.append({'key':f'cc_{i}','label':label[:250],'supported':not reason,'reason':reason,'required':True,'type':'checkbox' if checkbox else 'text','options':['true','false'] if checkbox else [],'value':'','max_length':300,'location':f'Controllo Word {i+1}','target':{'type':'control','index':i}})
 for i,cell in enumerate(root.findall('.//w:tc',NS)):
  if cell.find('.//w:sdt',NS) is not None or cell.find('.//w:tbl',NS) is not None or inside_control(cell):continue
  value=word_text(cell)
  if value and not re.fullmatch(r'[\s_.\u00a0\u2002\u2003]+',value):continue
  # Empty cells in a multi-column layout can be spacers, not answer fields.
  if not value and len(cell.getparent().findall('w:tc',NS))>2:continue
  prev=cell.getprevious()
  if prev is None or prev.tag!='{'+W+'}tc':continue
  label=word_text(prev)
  if len(label)<3 or len(label)>250 or re.fullmatch(r'[\s_.]+',label):continue
  fields.append({'key':f'cell_{i}','label':label,'supported':True,'required':True,'type':'text','options':[],'value':'','max_length':300,'location':f'Cella vuota di tabella {i+1}','target':{'type':'cell','index':i}})
 for key in sorted(set().union(*(token_paragraphs(part) for part in word_parts(z,root).values()))):fields.append({'key':key,'label':key,'supported':True,'required':True,'type':'text','options':[],'max_length':300,'target':{'type':'token'}})
 fields.extend(inline_blanks(root))
 choices=list(legacy_choices(root));fields.extend(choices)
 fields.extend(blank_blocks(root));fields.extend(standalone_choices(root))
 if len({f['key'] for f in fields})!=len(fields):raise ValueError('Identificativi dei campi Word ambigui: compilazione manuale')
 if len(fields)>200:raise ValueError('Più di 200 campi: dividere il modello o compilare manualmente')
 manual_choices=max(0,sum(bool(re.search(r'\bS[IÌ]\b.{0,20}\bNO\b',word_text(p),re.I)) for p in root.findall('.//w:p',NS))-len(choices))
 warning='Campi proposti da controlli, celle e spazi puntinati. Verificare etichette, dati e impaginazione sull’originale.'
 if manual_choices:warning+=f' {manual_choices} righe con scelte SI/NO restano da compilare e verificare manualmente.'
 if choices:warning+=' Le scelte dichiarative SI/NO richiedono una risposta esplicita: non vengono dedotte dai dati aziendali.'
 return {'format':'docx_structured','fields':fields,'pages':None,'manual_choices':manual_choices,'detector_revision':8,'warning':warning},z,root

def set_word_text(container,value):
 texts=container.findall('.//w:t',NS)
 if texts:
  texts[0].text=value
  for t in texts[1:]:t.text=''
 else:
  r=container.find('w:r',NS)
  if r is None:
   p=container.find('w:p',NS)
   if p is None:p=E.SubElement(container,'{'+W+'}p')
   r=E.SubElement(p,'{'+W+'}r')
  E.SubElement(r,'{'+W+'}t').text=value

def fill_docx(raw,values):
 meta,z,root=inspect_docx(raw);allowed={f['key']:f for f in meta['fields'] if f['supported']}
 if set(values)-set(allowed):raise ValueError('Campo strutturato non riconosciuto o protetto')
 inline=[];choices=[]
 for key,value in values.items():
  if not isinstance(value,str) or len(value)>300 or '\n' in value or '\r' in value:raise ValueError('Campo Word: massimo 300 caratteri, una riga')
  target=allowed[key]['target']
  if target['type']=='token':continue
  if target['type']=='inline':
   if value:inline.append((target,value))
   continue
  if target['type']=='legacy_choice':
   if value not in ('','true','false'):raise ValueError('Risposta dichiarativa SI/NO non valida')
   if value:choices.append((target,value))
   continue
  if target['type']=='single_choice':
   if value not in ('','true','false'):raise ValueError('Scelta della casella non valida')
   if value:choices.append((target,value))
   continue
  if target['type']=='blank_block':
   if value:
    paragraphs=root.findall('.//w:p',NS)
    for i,index in enumerate(target['indices']):set_word_text(paragraphs[index],value if i==0 else '')
   continue
  nodes=root.findall('.//w:sdt',NS) if target['type']=='control' else root.findall('.//w:tc',NS);node=nodes[target['index']]
  if target['type']=='control':
   if allowed[key]['type']=='checkbox':
    if value not in('','true','false'):raise ValueError('Scelta Word non valida')
    if not value:continue
    props=node.find('w:sdtPr',NS);box=props.find('w14:checkbox',NS);checked=box.find('w14:checked',NS)
    if checked is None:checked=E.SubElement(box,'{'+W14+'}checked')
    checked.set('{'+W14+'}val','1' if value=='true' else '0')
    glyph=box.find('w14:checkedState' if value=='true' else 'w14:uncheckedState',NS)
    code=glyph.get('{'+W14+'}val') if glyph is not None else None
    set_word_text(node.find('w:sdtContent',NS),chr(int(code,16)) if code and re.fullmatch('[0-9a-fA-F]{4,6}',code) else ('☒' if value=='true' else '☐'))
   elif value:set_word_text(node.find('w:sdtContent',NS),value)
  elif value:set_word_text(node,value)
 for target,value in choices:
  p=root.findall('.//w:p',NS)[target['index']]
  if target['type']=='single_choice':replace_choice_mark(p,target['position'],value=='true')
  else:
   for i,position in reversed(list(enumerate(target['positions']))):replace_choice_mark(p,position,(value=='true')==(i==0))
 for target,value in sorted(inline,key=lambda entry:(entry[0]['index'],entry[0]['start']),reverse=True):replace_inline(root.findall('.//w:p',NS)[target['index']],target,value)
 parts=word_parts(z,root);tokenvalues={k:v for k,v in values.items() if allowed[k]['target']['type']=='token'}
 for part in parts.values():token_paragraphs(part,tokenvalues)
 output=io.BytesIO()
 with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as out:
  for item in z.infolist():out.writestr(item,E.tostring(parts[item.filename],xml_declaration=True,encoding='UTF-8',standalone=True) if item.filename in parts else z.read(item.filename))
 return output.getvalue()

def open_pdf(raw):
 if len(raw)>20_000_000 or any(mark in raw for mark in (b'/ByteRange', b'/JavaScript', b'/OpenAction')):
  raise ValueError('PDF firmato, attivo o troppo esteso: percorso manuale')
 reader=PdfReader(io.BytesIO(raw))
 if reader.is_encrypted:raise ValueError('PDF protetto: percorso manuale')
 if len(reader.pages)>30:raise ValueError('Massimo 30 pagine per mappatura assistita')
 if any(key in reader.root_object for key in ('/AA','/OpenAction','/Names','/AcroForm')):
  raise ValueError('PDF interattivo: usare il percorso per i campi del modulo')
 if any('/AA' in page or '/Annots' in page for page in reader.pages):
  raise ValueError('PDF con annotazioni o azioni: percorso manuale')
 return reader

def validate_regions(pdf,fields):
 if len(fields)>100:raise ValueError('Massimo 100 regioni di compilazione')
 seen=set();regions=[]
 for field in fields:
  key=field.get('key','')
  if key in seen or not re.fullmatch('[a-zA-Z0-9_-]{1,100}', key):raise ValueError('Identificativo campo non valido')
  seen.add(key)
  index=int(field.get('page',0))-1
  rect=field.get('rect',[])
  if not 0<=index<len(pdf.pages) or len(rect)!=4 or not all(type(n) in (int,float) and math.isfinite(n) for n in rect):
   raise ValueError('Pagina o regione non valida')
  page=pdf.pages[index]
  left,top,right,bottom=rect
  if page.rotation or page.bbox[:2]!=(0,0) or not (0<=left<right<=page.width and 0<=top<bottom<=page.height and right-left>=15 and bottom-top>=10):
   raise ValueError('Regione fuori pagina, ruotata o troppo piccola')
  for previous,(x0,y0,x1,y1) in regions:
   if previous==index and left<x1 and right>x0 and top<y1 and bottom>y0:
    raise ValueError('Le regioni di compilazione si sovrappongono')
  for char in page.chars:
   if left<char['x1'] and right>char['x0'] and top<char['bottom'] and bottom>char['top'] and not re.fullmatch(r'[\s_.]+',char['text']):
    raise ValueError('La regione contiene testo originale: non è consentito coprire etichette o clausole')
  if not field.get('confirmed_blank',False):
   raise ValueError('Confermare visivamente che ogni regione è un campo vuoto compilabile')
  regions.append((index,rect))
 return regions

def inspect_pdf(raw):
 open_pdf(raw)
 fields=[]
 with pdfplumber.open(io.BytesIO(raw)) as pdf:
  for index,page in enumerate(pdf.pages[:10]):
   if page.rotation or page.bbox[:2]!=(0,0):continue
   words=page.extract_words()
   for word in words:
    if not re.fullmatch(r'[_.]{5,}',word['text']):continue
    rect=[word['x0'],max(0,word['top']-2),word['x1'],min(page.height,word['bottom']+2)]
    labels=[w['text'] for w in words if w['x1']<=rect[0]+1 and abs(w['top']-word['top'])<5]
    fields.append({'key':f'pdf_{len(fields)+1}','label':(' '.join(labels) or 'Campo da nominare')[:180],
     'page':index+1,'rect':rect,'supported':True,'required':True,'type':'text','value':'','max_length':300,
     'confirmed_blank':False,'location':f'Pagina {index+1} · regione proposta'})
  count=len(pdf.pages)
 return {'format':'pdf_mapped','fields':fields,'pages':count,
  'warning':'Regioni proposte: verificare visivamente coordinate, etichette e campi vuoti. Nessuna modifica all’originale.'}

def fill_pdf(raw,fields,values):
 reader=open_pdf(raw)
 with pdfplumber.open(io.BytesIO(raw)) as pdf:
  regions=validate_regions(pdf,fields)
 if set(values)-{field['key'] for field in fields}:raise ValueError('Campo PDF non mappato')
 overlays=defaultdict(list)
 for field,(index,(left,top,right,bottom)) in zip(fields,regions):
  value=values.get(field['key'],'')
  if not value:continue
  if len(value)>300 or '\n' in value or '\r' in value:raise ValueError('Massimo 300 caratteri su una riga')
  try:value.encode('cp1252')
  except UnicodeEncodeError:raise ValueError('Caratteri non supportati nel PDF: compilazione manuale')
  font=min(11,max(6,(bottom-top)/1.8))
  if stringWidth(value,'Helvetica',font)>right-left-2:
   raise ValueError('Il testo non entra nella regione: correggere il campo senza coprire il testo originale')
  overlays[index].append((left+1,top+font,value,font))
 writer=PdfWriter(clone_from=reader)
 for index,fields_on_page in overlays.items():
  page=writer.pages[index]
  width,height=float(page.mediabox.width),float(page.mediabox.height)
  if tuple(page.mediabox)!=tuple(page.cropbox) or tuple(page.mediabox)[:2]!=(0,0):
   raise ValueError('Ritaglio PDF non standard: percorso manuale')
  overlay=io.BytesIO()
  layer=canvas.Canvas(overlay,pagesize=(width,height))
  for x,y,value,font in fields_on_page:
   layer.setFont('Helvetica',font)
   layer.drawString(x,height-y,value)
  layer.save()
  overlay.seek(0)
  page.merge_page(PdfReader(overlay).pages[0])
 result=io.BytesIO()
 writer.write(result)
 return result.getvalue()

def preview_pdf(raw,source,page):
 reader=open_pdf(raw)
 if not 1<=page<=len(reader.pages):raise ValueError('Pagina non presente')
 box=reader.pages[page-1].mediabox
 png=subprocess.run(['pdftoppm','-f',str(page),'-l',str(page),'-singlefile','-scale-to','1500','-png',source],
  capture_output=True,check=True,timeout=20).stdout
 return {'png_base64':base64.b64encode(png).decode(),'width':float(box.width),'height':float(box.height),'pages':len(reader.pages)}

def main():
 req=json.load(sys.stdin);raw=Path(req['source']).read_bytes();op=req['operation']
 if op=='inspect-docx':print(json.dumps(inspect_docx(raw)[0],ensure_ascii=False))
 elif op=='fill-docx':Path(req['output']).write_bytes(fill_docx(raw,req['values']));print('{"ok":true}')
 elif op=='inspect-pdf':print(json.dumps(inspect_pdf(raw),ensure_ascii=False))
 elif op=='validate-regions':
  open_pdf(raw)
  with pdfplumber.open(io.BytesIO(raw)) as pdf:
   validate_regions(pdf,req['fields'])
  print('{"ok":true}')
 elif op=='fill-pdf':
  Path(req['output']).write_bytes(fill_pdf(raw,req['fields'],req['values']))
  print('{"ok":true}')
 elif op=='preview-pdf':
  print(json.dumps(preview_pdf(raw,req['source'],int(req.get('page',1)))))
 else:raise ValueError('Operazione non supportata')
if __name__=='__main__':
 try:main()
 except Exception as e:print(str(e),file=sys.stderr);sys.exit(1)
