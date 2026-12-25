"""Riscontro tecnico locale, nessuna autorizzazione contabile."""
import csv,sys,json,hashlib,zipfile
from collections import Counter
from pathlib import Path
root,zip_path=map(Path,sys.argv[1:])
def leggi(nome):
    with (root/nome).open(encoding='utf-8-sig') as file:
        return list(csv.reader(file,delimiter=';'))[1:]
index={str(a["i"]):a["sha"] for a in json.loads((root/"index.json").read_text())}
ref={r[0]:r for r in leggi("Riesame211.csv")}
coda=[r for r in leggi("Coda211.csv") if r[2]!="PDF da controllare"]
byid=[i for i in ref if ref[i][3]!="Verificare intestazione e servizio"]
with zipfile.ZipFile(zip_path) as z:
    hashes=Counter(hashlib.sha256(z.read(p)).hexdigest() for p in z.infolist() if not p.is_dir())
if len(coda)!=141 or Counter(index[i] for i in byid)!=Counter(r[1] for r in coda) or sum(hashes.values())!=249 or hashes!=Counter(index.values()):
    raise ValueError("Identità del lotto da verificare")
azioni={"Numero ripetuto":"Confrontare date, emittente, numero e totale","Copia identica":"Conservare una copia e verificare la provenienza","Confrontare originali":"Confrontare le versioni prima della registrazione","Possibile proforma":"Cercare la fattura definitiva","Pagamento fallito":"Verificare il pagamento e il documento separatamente","PDF multiplo":"Controllare le fatture estratte e mantenere il PDF padre","OCR locale · verifica manuale":"Verificare il testo sulla scansione","Verificare Paese":"Confermare se è un documento italiano","Numero assente":"Leggere il numero sul documento","XML senza PDF":"Chiedere il documento di supporto","Coppia da verificare":"Risolvere i dati discordanti","Verificare cambio":"Controllare la data del cambio e confermare il saldo"}
ripetuti=Counter(tuple(r[4:8]) for r in coda if r[3]=="Numero ripetuto" and all(r[4:8]))
out=[]
for i in byid:
    r=next(r for r in coda if r[1]==index[i] and r[2] not in ('PDF da controllare',))
    coda.remove(r)
    _,_,_,esito,note,flag,_,_=ref[i]
    azione=azioni.get(r[3],"Confermare valuta, lordo e acconti già dedotti" if r[2]=="Acconti e cambi" else "Controllare tipo e intestazione")
    if r[3]=="Numero ripetuto" and ripetuti[tuple(r[4:8])]==2:
        note="Stesso numero, data, totale e valuta in due file"
        azione="Confrontare emittente e contenuto prima di scegliere quale conservare"
    out.append([i,r[2],r[3],esito,note,flag,azione])
with (root/"Esiti-141.csv").open("w",encoding="utf-8-sig",newline="") as file:
    w=csv.writer(file,delimiter=";")
    w.writerow(["ID lotto","Gruppo","Esito app","Controllo tecnico","Calcolo","Parole rilevate","Verifica operatore"])
    w.writerows(out)
print(Counter(r[1] for r in out))
