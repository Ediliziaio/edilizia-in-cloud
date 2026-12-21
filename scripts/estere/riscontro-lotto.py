"""Confronto locale, senza copiare nomi o contenuti nel rapporto."""
import csv, hashlib, sys, zipfile
from collections import Counter
from pathlib import Path

archivio, cartella = map(Path, sys.argv[1:])
def leggi(nome):
    with (cartella / nome).open(encoding="utf-8-sig") as file:
        return list(csv.DictReader(file, delimiter=";"))

coda = leggi("Coda211.csv")
verificati = {r["SHA256"] for r in leggi("Verifica68.csv") if all(r[k]=="True" for k in ("Numero","Data","Importo"))}
with zipfile.ZipFile(archivio) as z:
    files = [p for p in z.infolist() if not p.is_dir()]
    if len(files)!=249 or sum(p.file_size for p in files)>250000000:
        raise ValueError("Lotto inatteso")
    hashes = Counter(hashlib.sha256(z.read(p)).hexdigest() for p in files)
residuo = hashes.copy()
residuo.subtract(r["SHA256"] for r in coda)
if len(coda)!=211 or min(residuo.values())<0 or sum(residuo.values())!=38:
    raise ValueError("Coda non coerente con lo ZIP")
azioni = {
    "Copia identica":"Escludere la copia dopo confronto con il file conservato",
    "Numero ripetuto":"Confrontare emittente, data, tipo e numero senza eliminare zeri",
    "Confrontare originali":"Confrontare importi e valuta dei documenti collegati",
    "Verificare servizio":"Confermare intestazione e natura della prestazione",
    "Possibile proforma":"Richiedere la fattura definitiva o confermare il tipo",
    "Pagamento fallito":"Verificare pagamento separatamente dalla validità del documento",
    "Verificare cambio":"Verificare valuta, data e quotazione",
    "Verificare acconti e valuta":"Collegare anticipi e saldo e confermare la valuta",
    "PDF multiplo":"Verificare intervalli di pagine e separare mantenendo la fonte",
    "XML senza PDF":"Controllare XML e cercare eventuale allegato",
    "Numero assente":"Riscontrare il numero sul documento",
    "Verificare Paese":"Confermare il Paese del fornitore",
    "Coppia da verificare":"Risolvere discrepanze tra PDF e XML",
    "OCR locale · verifica manuale":"Confrontare la lettura con la scansione"
}
with (cartella/"Riscontro-finale-211.csv").open("w",encoding="utf-8-sig",newline="") as out:
    w=csv.writer(out,delimiter=";")
    w.writerow(["Riga coda","Impronta","Occorrenze ZIP","Riscontro tecnico precedente","Esito","Azione","Stato"])
    for i,r in enumerate(coda,1):
        h=r["SHA256"]
        azione=azioni.get(r["Esito"],"Confermare totale e valuta" if r["Gruppo"]=="Acconti e cambi" else "Classificare il documento")
        w.writerow([i,h,hashes[h],"Numero, data e importo" if h in verificati else "Da completare",r["Esito"],azione,"Sospeso"])
print("File",len(files),"impronte distinte",len(hashes),"file in coda",len(coda),"già riscontrati",len(verificati.intersection(hashes)))
