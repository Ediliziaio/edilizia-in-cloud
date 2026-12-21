"""Confronta le 211 righe escluse dalle coppie con il registro demo via stdin."""
import json, csv, sys
from pathlib import Path
from decimal import Decimal
from collections import Counter
root=Path(sys.argv[1])
def leggi(nome):
    with (root/nome).open(encoding="utf-8-sig") as f:
        return list(csv.reader(f,delimiter=";"))[1:]
index={str(a["i"]):a["sha"] for a in json.loads((root/"index.json").read_text())}
verifica={a[0]:a for a in leggi("Verifica.csv")}
dati=json.load(sys.stdin)
registro={d["impronta"]:d for d in dati}
if len(registro)!=70 or len(dati)!=70:raise ValueError("Registro incompleto")
esiti=[]
for i,gruppo,_,esito,riscontro,flag,_,_ in leggi("Riesame211.csv"):
    d=registro.get(index[i])
    stato="Da verificare"
    if d:
        r=verifica[i]
        giorno,mese,anno=r[6].lower().replace(".","").split()
        iso=f"{anno}-{'gen feb mar apr mag giu lug ago set ott nov dic'.split().index(mese)+1:02d}-{int(giorno):02d}"
        if esito!="Verificare intestazione e servizio" or d["numero"]!=r[5] or d["data"]!=iso or Decimal(str(d["totale"]))!=Decimal(r[7].replace(",",".")) or r[8]!="EUR":
            raise ValueError("Discordanza riga "+i)
        stato="Bozza demo TD17"
        riscontro="Impronta, numero, data e importo corrispondenti"
    esiti.append([i,gruppo,esito,riscontro,flag,stato])
if len(esiti)!=211 or Counter(index[r[0]] for r in esiti)!=Counter(r[1] for r in leggi("Coda211.csv")) or sum(x[-1]=="Bozza demo TD17" for x in esiti)!=70:
    raise ValueError("Coda non coerente")
with (root/"Collaudo-211.csv").open("w",encoding="utf-8-sig",newline="") as out:
    w=csv.writer(out,delimiter=";")
    w.writerow(["ID lotto","Gruppo","Esito tecnico","Riscontro","Anticipi da controllare","Stato simulazione"])
    w.writerows(esiti)
print(Counter(x[-1] for x in esiti))
