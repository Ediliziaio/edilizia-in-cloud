-- ============================================================================
-- Una fattura ricevuta sta nello scadenzario appena arriva (30/11/2026)
-- ----------------------------------------------------------------------------
-- Finora il pagamento di una fattura ricevuta entrava nello scadenzario solo
-- quando qualcuno la «registrava» a costo: fino a quel momento la scadenza era
-- già letta e scritta dentro la fattura, ma per la piattaforma non era un
-- debito. Su Impresa Vulcano sono 46 fatture per 123.614 €, di cui 97.380 a
-- Ri.Ba., ferme fuori da ogni conto — due di IMBERTI LEGNAMI del 31/12/2025 da
-- 69.300 € in totale, in stato «letta» da undici mesi.
--
-- Sono due domande diverse: «quanto devo pagare e quando» (tesoreria) e «a
-- quale conto e a quale commessa va il costo» (contabilità). La prima non deve
-- aspettare la seconda.
--
-- Qui `scadenzario_fonti` guadagna un quarto blocco: le fatture ricevute non
-- ancora registrate, una riga per rata del piano di pagamento. Tutto quello
-- che legge da questa RPC — elenco, i quattro riquadri, i totali, il CSV, i
-- filtri — le vede da sé, senza altre modifiche.
--
-- Una fattura SENZA scadenza entra comunque, con la data vuota: il filtro
-- «Senza data» esiste già, e una riga senza data si vede e si corregge, mentre
-- una fattura che non c'è non la cerca nessuno.
-- ============================================================================

-- Il riferimento alla fattura ricevuta: serve alle righe costruite da
-- `scadenzario_fonti` per farsi aprire, e `scadenze` è il loro tipo di ritorno.
alter table public.scadenze
  add column if not exists fattura_ricevuta_id uuid references public.fatture_ricevute(id) on delete set null;

comment on column public.scadenze.fattura_ricevuta_id is
  'La fattura ricevuta da cui viene questa scadenza. Oggi la valorizzano solo le righe costruite da scadenzario_fonti per le fatture non ancora registrate a costo (auto_source = fonte_fattura).';

-- Le fatture non registrate si cercano per azienda a ogni apertura dello scadenzario.
create index if not exists idx_fatture_ricevute_da_registrare
  on public.fatture_ricevute (company_id)
  where company_cost_id is null;

