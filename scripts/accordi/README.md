# Accordi a misura

La migrazione 20291231101000 va applicata prima del frontend. Il comportamento è facoltativo per ciascun contratto. Nessuna procedura importa dati aziendali in produzione.

In Contratto e SAL abilita l’elenco dell’accordo, indica i codici di riserva per le ore senza codice e verifica le unità. Un codice esplicito ha la precedenza. Le voci orarie generiche sono attrezzature solo se è stato configurato il relativo codice. Per i materiali senza una tariffa diretta occorre un costo unitario di listino o di prelievo. Il costo totale già arrotondato non basta. I documenti storici privi del costo unitario richiedono verifica. Registra come pregresso solo gli importi esterni che non sono già compresi nelle misure cumulative.

Salva i rendiconti dopo aver impostato l’accordo. Controlla la bozza, conferma le righe e apri «Porta i rendiconti delle località» prima di creare il SAL. Non reimportare lavori già contabilizzati a mano. Il calcolo dei materiali conserva l’arrotondamento del prodotto binario a due decimali prima del coefficiente. Le differenze di arrotondamento del ribasso si distribuiscono per progressivo.

## Prova locale

Da root, con openpyxl e le dipendenze Node del progetto. Il file di input rimane esterno al repository.

```sh
python3 scripts/accordi/estrai.py /percorso/10_COSTI_COMUNE_DI_BRESCIA.xlsx > /tmp/accordo.json
node scripts/accordi/prova.mjs /tmp/accordo.json originale
node scripts/accordi/prova.mjs /tmp/accordo.json
```

La prima prova include fino al 2 dicembre solo i costi compatibili con le date delle schede. La seconda usa il 18 novembre per la fornitura di Via Valotti, come da misura registrata. Per 33 righe senza data strutturata si legge il giorno nella descrizione. Per le tre rimanenti si usa l’ultima data della località, verificata sulle misure. Le presenze sono aggregate. La simulazione assegna nomi di lotto distinti per associare un costo a ciascuna fornitura senza inventare prezzi di vendita. Il controllo confronta per località tutte le coppie quantità/prezzo e il totale. I valori nella sezione contabilità sono usati solo nelle asserzioni.

PGlite esegue le funzioni SQL di conversione del rapportino, salvataggio, conferma, trasferimento, anteprima, creazione ed emissione in memoria. Lo schema minimo sostituisce autorizzazioni, anagrafiche, funzioni accessorie e registro delle ritenute. Non testa l’interfaccia completa, i permessi di produzione, il magazzino reale o l’invio. Verificare su staging con lo schema completo prima del rilascio.
