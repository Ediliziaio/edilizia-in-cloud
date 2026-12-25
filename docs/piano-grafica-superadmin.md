# Area superadmin: la stessa grafica dell'area azienda (24/12/2026)

L'area superadmin usa gli stessi pezzi dell'area azienda, non una copia: la classe `eic-azienda` sul `body`, i tre fogli
di stile (`area-azienda.css`, `cornice-azienda.css`, `area-azienda-scuro.css`), `PaginaAzienda` per titolo, schede e
comandi, `OperationalSummary` per i numeri, `BarraElenco` per ricerca e filtri, `BarreTabelle` per le tabelle larghe,
`stileMenu.ts` per il menu laterale.

## Regole

1. Titolo, icona e comandi su una riga sola. Niente fasce blu, niente sottotitoli.
2. Un solo bottone pieno per pagina («Nuovo…»); le azioni secondarie in contorno o nel menu «Altre azioni».
3. Numeri della pagina in una fascia, non in quattro riquadri alti.
4. Una barra sola con ricerca e filtri. Gli stati stanno in una tendina, non in una fila di pillole.
5. Tabelle vere su computer e tablet, ogni riga su una riga; se non ci sta, si trascina di lato.
6. Avvisi arancio, mai gialli.

## Pagine del menu

| Gruppo | Pagine |
|---|---|
| Ogni giorno | Dashboard, Attività, Email, Chat |
| Clienti e assistenza | Elenco clienti, Utenti, Assistenza (hub) |
| Fatturato | Fatturato (hub), Clienti Servizi, Insoluti, Fatturazione elettronica, Coorti di ricavo |
| Prodotto e listini | Funzionalità Azienda, Annunci, Prezzari regionali, Libreria listino, Manodopera, Coefficienti TFR |
| AI e formazione | AI (hub), Portale Formazione |
| Operazioni | Salute piattaforma, Consumi per azienda, Connessioni |
| Growth | Traffico sito, Siti e Google, Referral, Produttori, Commercialisti |
| Marketing | Dashboard, Outreach, Contatti, Form Builder, Lead Scraper, Opportunità, Calendario, Simulatore ROI, Report, Email, SMS, WhatsApp (Meta), WhatsApp dal telefono, Automazioni, Agenti AI |
| Impostazioni | Profilo, Team, Info piattaforma, Campi, Prodotti e servizi, Modelli di cantiere, Integrazioni, API e MCP, Calendari, Pipeline, Banking, Email, Esclusioni Meta, Notifiche, Registro, Sicurezza, Operazioni, Webhook in uscita, Registro webhook |

## Ordine

1. Cornice (`AdminLayout`), menu e barra in alto.
2. Testate, schede e riepiloghi condivisi.
3. Le pagine, gruppo per gruppo.
4. Controlli: vetro chiaro e scuro, sbordi a 390, 768, 1024 e 1440, cambio scheda fermo.
5. Prove collegate, ESLint, controllo dei tipi, foto finali.
