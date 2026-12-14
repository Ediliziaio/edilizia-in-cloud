"""Verifica geometria e contenuti dei documenti dell'indice con Poppler."""
import concurrent.futures, json, re, subprocess, sys
from pathlib import Path
from xml.etree import ElementTree as ET

root, out = map(Path, sys.argv[1:3])
files = [root / f for f in re.findall(r'data-area="[^"]+" href="([^"]+)"', (root/'Catalogo.html').read_text())]
assert len(set(files)) == len(files) == 602

def check(f):
    pdf = f.with_suffix('.pdf')
    tree = ET.fromstring(subprocess.check_output(['pdftotext','-bbox-layout',str(pdf),'-']))
    pages = tree.findall('.//{*}page')
    issues = []
    for i, page in enumerate(pages,1):
        words = page.findall('.//{*}word')
        text = ' '.join(w.text or '' for w in words)
        if len(text.strip()) < 20: issues.append([i,'pagina quasi vuota',text])
        if re.search(r'\b(undefined|NaN|Infinity|\[object Object\])\b',text): issues.append([i,'valore mancante'])
        for w in words:
            if any(float(w.get(a)) < -1 for a in ('xMin','yMin')) or any(float(w.get(a))>float(page.get(b))+1 for a,b in [('xMax','width'),('yMax','height')]):
                issues.append([i,'fuori pagina',w.text])
                break
    return dict(file=str(pdf.relative_to(root)),pagine=len(pages),anomalie=issues)

with concurrent.futures.ThreadPoolExecutor(4) as pool:
    rows = list(pool.map(check,files))
out.write_text(json.dumps(rows,ensure_ascii=False,indent=2))
print(len(rows),sum(r['pagine'] for r in rows),sum(bool(r['anomalie']) for r in rows))
