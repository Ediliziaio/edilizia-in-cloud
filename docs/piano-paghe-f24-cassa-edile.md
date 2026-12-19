# Piano: cedolini, F24 e Cassa Edile collegati a Scadenzario, Prima Nota e banca

Aperto il 09/12/2026 dopo che il Libro Unico di C.R.E.A. Innovazioni (Ranocchi Software,
settembre 2026) non si lasciava leggere: 0 cedolini su 9.

## Stato di partenza (verificato, non supposto)

| Pezzo | Com'era |
|---|---|
| Lettura Libro Unico | Parole chiave di Zucchetti/TeamSystem/Inaz. Ranocchi non riconosciuto; una busta edile scambiata per «Cassa Edile»; busta su due facciate spezzata in due documenti. |
| Importi letti | netto, lordo, trattenute, IRPEF, contributi dipendente. Niente addizionali, Cassa Edile, voci, imponibili. |
| F24 caricato dal consulente | Archiviato come PDF «Solo ufficio» in `hr_paghe_documenti`. Mai letto, mai collegato a niente. |
| F24 composto (`f24_componi`) | Bozza da IVA + ritenute IRPEF dei cedolini. Niente INPS, niente addizionali. |
| `f24_entries` | Guardia rigida (`fiscalita_guard`): codici ammessi (`f24_codice_ammesso`), importo > 0, riferimento ≥ 5 caratteri, non cancellabile, pagato immutabile, pagamento solo con quietanza. |
| Scadenzario | Legge solo `scadenze`. `f24_entries` non vi compare. Esiste il tipo `scadenza_fiscale`, che Tesoreria già propone nel pannello F24. |
| Prima Nota | Un F24 riconciliato in banca scrive una riga generica `fiscale`. |
| Cassa Edile | Solo un'etichetta nel parser e un 22 % nel costo orario. Nessun versamento, nessuna scadenza. |
| Costo orario | `employees.costo_orario` manuale (vuoto), `gross_salary` 0 per tutti i 9 dipendenti di CREA. Il cedolino non lo tocca. |
| Contabilità generale | `contabilita_scritture` vuota in tutto il database: non si costruisce lì. |

## Dato di prova (settembre 2026, i file veri)

Somma IRPEF dei 9 cedolini = 1.171,16 = totale a debito della sezione erario dell'F24
(1001: 1.155,85 + 1075: 15,31). Crediti compensati: 98,63 (1701) e 360,69 (1704), uguali alle
voci 418 e 430 del riepilogativo. INPS: DM10 4.371,00 + CXX 358,00 (gestione separata del
collaboratore: 35,03 % di 1.021,00). Questi numeri sono il collaudo della lettura.

## Fasi

1. **Lettura** (codice, senza AI): cedolino Ranocchi completo (lordo, trattenute da voci,
   addizionali, contributi per ente, imponibile, voci con codice) e F24 (sezioni erario, INPS,
   regioni, locali; debiti e crediti; periodo). Test su dati del layout vero.
2. **Salvataggio**: colonne nuove su `hr_cedolini`, `hr_paghe_documenti.dati` per il dettaglio,
   RPC `paghe_salva_caricamento` che le scrive e che registra l'F24.
3. **F24 reale**: tabella `f24_versamenti` (un F24 = un PDF, righe e saldo), righe in
   `f24_entries` per i codici ammessi, scadenza in `scadenze` (`scadenza_fiscale`, visibile in
   Scadenzario e nel pannello Tesoreria già esistente). Controllo «ritenute dei cedolini = F24».
4. **Cassa Edile**: `cassa_edile_versamenti` per mese, importo stimato dalle buste (accantonamenti
   e contributo del lavoratore), da confermare con la denuncia; scadenza propria in `scadenze`.
5. **Prima Nota e banca**: la riconciliazione usa le scadenze; la quota si distingue per tributo.
6. **Costo orario dal cedolino**: proposta (non automatica) di `employees.costo_orario` dal
   costo reale del mese, applicabile dal titolare.
7. **Interfaccia**: in Cedolini la sezione «Altri documenti» mostra F24 e Cassa Edile con
   stato, scadenza e riconciliazione.
8. **Collaudo**: transazioni annullate su CREA, caricamento vero dal browser, guardiani
   (registro migrazioni, viste, funzioni aperte ad anon, `riga appena creata`).
