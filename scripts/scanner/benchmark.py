"""Confronto locale, senza salvare le immagini o il testo riconosciuto."""
import hashlib, os, re, subprocess, sys, zipfile, json, pathlib, time
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
os.environ['OMP_THREAD_LIMIT']='1'
def pdf():
    seen=set()
    for folder in sys.argv[1:]:
        for path in sorted(pathlib.Path(folder).rglob('*')):
            if path.suffix.lower() not in ('.pdf','.zip') or not path.is_file(): continue
            with zipfile.ZipFile(path) if path.suffix.lower()=='.zip' else open(path,'rb') as f:
                for item in (f.infolist() if isinstance(f,zipfile.ZipFile) else [None]):
                    if item and (not item.filename.lower().endswith('.pdf') or item.file_size>18000000 or '__MACOSX' in item.filename): continue
                    data=f.read(item) if item else f.read()
                    key=hashlib.sha256(data).digest()
                    if key in seen or not data.startswith(b'%PDF'):continue
                    seen.add(key)
                    yield data
                    if len(seen)>=100:return

def run(cmd,data):
    return subprocess.run(cmd,input=data,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=True,timeout=90).stdout
def read(data):
    text=run(['tesseract','stdin','stdout','-l','ita','--psm','6'],data).decode()
    return len(text.strip()),Counter(re.findall(r'\b\d+(?:[.,]\d+)?\b',text))
def test(data):
    try:
        jpg=run(['pdftoppm','-singlefile','-scale-to','1450','-jpeg','-jpegopt','quality=95','-'],data)
        corrected=run(['deno','run','--cached-only','--no-lock','--node-modules-dir=none','scripts/scanner/prova.ts'],jpg)
        a,n=read(jpg)
        b,m=(a,n) if corrected==jpg else read(corrected)
        return Counter(ok=1,modificati=int(corrected!=jpg),con_testo=int(a>=30),caratteri_prima=a,caratteri_dopo=b,numeri_persi=sum((n-m).values()),numeri_aggiunti=sum((m-n).values()))
    except (subprocess.SubprocessError,OSError):return Counter(errori=1)
if __name__=='__main__':
    total=Counter()
    with ThreadPoolExecutor(max_workers=2) as pool:
        for i,r in enumerate(pool.map(test,pdf()),1):
            total.update(r)
            if i%10==0:print(i,json.dumps(total),flush=True)
    print(json.dumps(total))
    if total['ok']!=100:sys.exit(1)
