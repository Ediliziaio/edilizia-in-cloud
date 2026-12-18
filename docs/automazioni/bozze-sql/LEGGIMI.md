# Bozze di modifiche al database — NON applicate

Questi file **non sono migrazioni**: stanno qui apposta, fuori da `supabase/migrations/`,
perché un file in quella cartella va in produzione al primo push (vedi `CLAUDE.md`).
Nessuno di questi è stato eseguito su alcun database. Per applicarne uno, con il via di Florin:
rileggerlo sullo schema vero, applicarlo con `apply_migration`, riallineare la versione, e solo
allora salvarlo in `supabase/migrations/` con la numerazione del progetto.

Le protezioni del motore (`supabase/functions/_shared/automationGuards.ts`) **funzionano già senza
questi file**, una volta pubblicate le funzioni. Le bozze chiudono i buchi che dal solo codice non
si possono chiudere.

| File | Cosa chiude | Senza, cosa resta scoperto |
|---|---|---|
| `01_importazione_marcata.sql` | L'importazione marca la riga nel momento in cui la crea | I pochi secondi fra la creazione e la scrittura del registro, e solo per i file che hanno una colonna «fonte» propria |
| `02_accesa_dal_per_tutte.sql` | La data di accensione la scrive il database a ogni pubblicazione | Le automazioni pubblicate dalla galleria dei modelli o dalla pianificazione in blocco non hanno la data (si comportano come prima: recuperano l'arretrato) |
| `03_indici_tetto_persona.sql` | Velocità del conteggio dei messaggi per persona | Niente di funzionale: solo lentezza se i registri crescono molto |
| `04_catena_dagli_eventi_del_database.md` | La catena passa anche attraverso gli eventi nati da una modifica fatta da un'automazione | Un giro A → modifica → evento → A non porta la catena: lo ferma solo il tetto delle 20 partenze all'ora |
| `05_tipo_scadenza_nelle_iscrizioni.sql` | Il database accetta l'iscrizione di una scadenza (segnale «incasso scaduto») | Le automazioni sugli incassi scaduti non riescono a iscrivere niente |
