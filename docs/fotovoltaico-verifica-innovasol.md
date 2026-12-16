# Preventivatore fotovoltaico · verifica locale Innovasol

Il caso di riferimento è un kit da 6 kWp con accumulo da 16 kWh e totale di 9.000 € IVA inclusa. Verifica visiva delle impostazioni e del configuratore su localhost, analisi del codice e test automatici. Nessun caricamento di documenti del cliente o invio a servizi reali per il collaudo.

## Percorso di lavoro e priorità

| Fase | Riscontro e intervento consigliato | Prova di accettazione |
|---|---|---|
| Modello | Il profilo fornisce il logo da 668 × 193 px. Accesso al modello generale portato in alto. Mostrare anche la provenienza del modello salvato su ogni vecchia bozza. | Confrontare copertina, testata e ultima riga sopra il piè di pagina sia su una nuova proposta sia su una copia di una vecchia. |
| Cliente | Privilegiare la ricerca in anagrafica. Rimandare i dati necessari solo per la firma alla conferma. | Cambiando cliente evitare che restino bollette o dati personali del cliente precedente. |
| Immobile | Distinguere indirizzo del cliente e posizione dell'impianto. Mettere in evidenza il punto effettivo usato nel calcolo. | Spostando il punto richiedere una nuova stima prima della generazione. |
| Consumi | PDF, JPG, PNG e WebP fino a 20 MB ciascuno. Controllo dell'impronta del file, lettura asincrona e conferma. Riassumere periodo, kWh, prezzo e fonte. Aprire fasce e profili orari solo per la revisione. | Caricare due volte lo stesso file, poi due file diversi con mesi sovrapposti. Il controllo dell'impronta da solo non riconosce le sovrapposizioni. Verificare anche la correzione manuale dopo una lettura fallita. |
| Tetto | PVGIS semplice usa 30° e sud in assenza di parametri. Esplicitare l'ipotesi vicino alla stima. Con più falde usare le geometrie salvate. | Confrontare est e ovest, tetto senza mappa e guasto del servizio. Controllare le dimensioni reali dei moduli prima di proporre la posa. |
| Impianto | 312 kit disponibili. Ora il kit attivo nasconde i campi manuali incompatibili. Prossima priorità, filtrare per potenza, accumulo e compatibilità elettrica prima del prezzo. | Passare da manuale a kit A, poi B e tornare al manuale. Verificare prezzo, servizi, manodopera e disegno. Il ripristino in memoria vale nella stessa apertura della fase. |
| Finanza | Lo scenario scelto modifica l'impianto. Le prove con i cursori restano temporanee. Valutare un comando esplicito per salvare una variante separata. | Verificare che un cambio temporaneo di tariffa non alteri i valori della proposta salvata. |
| Impresa | Tenere visibili i soli campi pertinenti al tipo di cliente. Separare i costi interni dai dati destinati al PDF. | Confrontare una proposta per privato e una per impresa a parità di kit. |
| Genera | Il modello editoriale riporta lo scenario iniziale nelle ipotesi energetiche quando presente senza kit. Il disegno dipende dal salvataggio e dalla sezione tetto abilitata. | Confrontare produzione, potenza, accumulo, IVA e totale con la versione salvata. Evidenziare le modifiche successive all'ultima generazione. |

## Fonte della stima

[PVGIS JRC, API non interattiva](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/using-pvgis-5/api-non-interactive-service_en). La funzione locale usa PVcalc 5.3 con SARAH3. Il calcolo distingue irraggiamento sul piano e produzione netta per evitare di applicare le perdite due volte. La radiazione stimata non certifica l'assenza di ombre locali.
