"""python3 estrai.py file.xlsx > /tmp/accordo.json (richiede openpyxl)."""
import json
import sys
import openpyxl

sedi = []
for foglio in openpyxl.load_workbook(sys.argv[1], data_only=True).worksheets[1:]:
    rows = list(foglio.values)
    ore = next(i for i, r in enumerate(rows) if r[0] == 'MANODOPERA')
    fine = next(i for i, r in enumerate(rows) if r[0] == 'CODICE')
    righe = []
    for i, r in enumerate(rows[:fine]):
        if not isinstance(r[0], (float, int)) or not isinstance(r[4], (float, int)):
            continue
        desc = r[1].strip()
        cat = ('materiale' if i < ore else 'mezzo' if 'autocar' in desc.lower()
               else 'voce' if 'attrezz' in desc.lower() else 'manodopera')
        righe.append(dict(data=str(r[3])[:10], descrizione=desc, categoria=cat,
                          quantita=r[0], costo=r[4], unita='cad' if i < ore else 'h'))
    # La sezione contabilità è solo il riferimento di verifica.
    atteso = next(r[5] for r in rows if str(r[4]).startswith('TOTALE CONTAB'))
    verifica = [(r[3], r[4]) for r in rows[fine+1:] if isinstance(r[3], (float, int)) and isinstance(r[4], (float, int))]
    sedi.append(dict(nome=foglio.title.strip(), righe=righe, atteso=atteso, verifica=verifica))
json.dump(sedi, sys.stdout)
