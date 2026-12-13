# Giornata di lavoro e schede attività

Demo Azienda 2 con dati sintetici. [Registro di venerdì 11 dicembre](http://127.0.0.1:8204/azienda/attivita?tab=registro&giorno=2026-12-11&riepilogo=persone) · [Gantt](http://127.0.0.1:8204/azienda/attivita?vista=gantt)

### 📊 BASELINE vs FINALE
| Metrica | Prima | Dopo |
|---|---|---|
| Altezza della scheda di modifica sul desktop della demo | 1115 px | 793 px |
| Corpo della scheda di modifica | 1103 px in 928 px | 606 px in 606 px |
| Prove applicative mirate | 306 | 312 con riesecuzioni |
| File rimossi | — | 0 |
| Build, audit npm, bundle e Lighthouse | Non misurati | Non misurati |

### 🗑️ RIMOSSO
Nessun file eliminato. La conversazione estesa in verticale è sostituita da quattro sezioni.

### 🔒 SECURITY FIX
| Problema | Severità | Fix |
|---|---|---|
| Sovrapposizione di delega al registro e visibilità HR | Alta | La vista delle presenze richiede il permesso Personale. I rapportini conservano i controlli di Ore e persone e le scadenze richiedono la visibilità di squadra. Policy del database invariate. |
| Scrittura allegati | Media | Pulsante e trascinamento disabilitati in sola lettura. Cache distinta per azienda, attività e utente. |

### 🐛 BUG CORRETTI
| Problema | File e riga | Causa | Intervento |
|---|---|---|---|
| Rischio di rappresentare solo le prime 40 operazioni | RegistroGiornata.tsx 167 | Paginazione | Per una persona e un giorno la distribuzione oraria usa tutte le pagine del filtro verificando gli ID. |
| Scorrimento della scheda | AttivitaStaff.tsx 1147 | Dati e conversazione in successione | Due colonne da 1024 px e collegamenti secondari richiudibili. |

### ♿ ACCESSIBILITÀ
Barre orarie con quantità e stato di selezione. Gantt con pulsanti, date, stati testuali e nomi accessibili. Resta il caricamento via pulsante accanto al trascinamento.

### ✨ UX MIGLIORATA
Giulia ha 8 ore previste, 8 ore di presenza e 5 righe nel registro. Alle 09.42 compare la verifica delle misure. Luca ha 3 ore in Via Roma e 5 a Villa Sole, entrambe da approvare. Le ore di presenza, le timbrature e i rapportini descrivono grandezze sovrapposte. Le operazioni sono eventi puntuali che possono raggruppare modifiche ravvicinate.

### ⚡ PERFORMANCE
La lettura completa degli eventi è limitata alla singola giornata per persona. I giorni molto intensi richiedono una richiesta ogni 40 righe. Le ore di cantiere riusano il registro giornaliero esistente.

### ✅ CHECKLIST TEST FINALE
- [x] Browser locale, giornate di Giulia e Luca, selezione oraria e Gantt a 7 e 14 giorni.
- [x] Apertura dei due popup, lettura messaggio, navigazione allegati e checklist.
- [x] Orario standard, eccezioni HR, turni non definiti, pausa, timbratura incompleta e fuso italiano.
- [x] Trascinamento e download nel test del componente con archivio simulato, inclusa sola lettura.
- [ ] Selettore file nativo, storage reale, revoca e due aziende su staging.
- [ ] Build completa, lint globale, audit npm, interruzione rete, Safari, Firefox, telefono fisico, console e Lighthouse.

### 🔴 PROBLEMI NON RISOLTI
| Problema | Limite | Intervento proposto | Priorità |
|---|---|---|---|
| Scadenze storiche | Mostrate le attività ancora aperte oggi e dovute entro il giorno scelto | Ricostruire lo stato a fine giornata da uno storico completo di scadenze e assegnazioni | Alta |
| Orario storico | In assenza della giornata HR si usa il piano corrente quando definito | Versionare i cambi di contratto e gestire turni a cavallo della mezzanotte | Alta |
| Durata del lavoro | Le operazioni non misurano il lavoro fuori dal gestionale | Inserimento volontario di intervalli su attività con verifica delle sovrapposizioni | Media |
| Allegati | La sessione del selettore file si è interrotta | Verificare su staging il ciclo di caricamento e download con file di prova | Alta |

Per ripristinare l’interfaccia precedente, annullare il commit relativo a questo intervento. Nessuna nuova migrazione in questo passaggio.
