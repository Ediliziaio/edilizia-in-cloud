"""OCR offline, immagini dello ZIP oppure PDF privi di testo. Scrive un nuovo file privato."""
import hashlib,subprocess as sp,sys,zipfile,os,json,tempfile
os.umask(0o077)
def run(args,data):
 return sp.run(args,input=data,stdout=sp.PIPE,stderr=sp.DEVNULL,timeout=60,check=True).stdout
def leggi(raw):
 return run(['tesseract','stdin','stdout','-l','ita+eng'],raw).decode('utf8','replace').strip()
def pagine(raw):
 info=run(['pdfinfo','-'],raw).decode('utf8','replace')
 count=int(next(line.split(':')[1] for line in info.splitlines() if line.startswith('Pages:')))
 if not 1<=count<=30:raise ValueError()
 return [leggi(run(['pdftoppm','-scale-to','2200','-singlefile','-f',str(i),'-png','-'],raw)) for i in range(1,count+1)]
out={}
errors=0
with zipfile.ZipFile(sys.argv[1]) as z:
 if len(z.infolist())>1000 or sum(f.file_size for f in z.infolist())>250000000:raise ValueError('Lotto troppo grande')
 for f in z.infolist():
  ext=f.filename.lower().split('.')[-1]
  if ext not in ('jpg','jpeg','png','pdf') or f.file_size>32000000:continue
  try:
   raw=z.read(f)
   key=hashlib.sha256(raw).hexdigest()
   if key in out:continue
   if ext=='pdf' and run(['pdftotext','-','-'],raw).strip():continue
   text='\n'.join(pagine(raw)) if ext=='pdf' else leggi(raw)
   if text:out[key]=text[:40000]
   else:errors+=1
  except (sp.SubprocessError,ValueError,StopIteration,zipfile.BadZipFile):errors+=1
with open(sys.argv[2],'x') as dest:json.dump(out,dest,ensure_ascii=False)
print('Testi OCR',len(out),'da rivedere senza testo',errors)
