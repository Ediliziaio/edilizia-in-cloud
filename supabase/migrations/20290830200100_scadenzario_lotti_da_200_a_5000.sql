-- Applicata con apply_migration e riallineata alla versione 20290830200100 (20290830200000
-- era già presa da un'altra migrazione nel registro, non ancora nel repository locale:
-- verificato nel registro, non solo nel filesystem).
--
-- Contesto: lo Scadenzario (/azienda/billing, pagina Scadenzario) va in timeout
-- (statement_timeout, 57014) per aziende con molte scadenze. Confermato su Demo Azienda 2
-- (1.505 righe in `scadenze`): la RPC public.scadenzario_fonti(), chiamata da ogni
-- caricamento/riepilogo, impiega circa 6,4s; il ruolo authenticated ha statement_timeout=8s,
-- quindi basta un filo di carico in più per sforare.
--
-- Causa isolata (misurata in transazioni annullate, impersonando un utente vero di Demo
-- Azienda 2, mai scritture reali):
--   - public.scadenze_saldi_operativi raggruppa le scadenze visibili in lotti da 200
--     ((visible.rn-1)/200) e per ciascun lotto chiama private.scadenze_saldi_autorizzati.
--   - private.scadenze_saldi_autorizzati ha un guard `cardinality(p_ids)>200` che impone
--     quel limite anche a chi la chiama con un lotto più grande (es. public.scadenze_saldi_per_id,
--     non toccata qui: ha il suo proprio guard indipendente, usato con pochi id per volta).
--   - Con 1.505 righe / 200 = 8 chiamate a scadenze_saldi_autorizzati, invece di una sola.
--
-- Misura PRIMA (8 lotti da 200, funzione originale): query sulla vista intera per Demo
-- Azienda 2 → 2.204 ms, 1.505 righe.
-- Misura DOPO (1 lotto da 1.505, con questa correzione applicata nella stessa transazione
-- poi annullata): 1.953 ms, 1.505 righe identiche riga per riga (confronto EXCEPT nei due
-- versi: 0 differenze).
--
-- ATTENZIONE — la correzione riduce il tempo evitabile di circa 250 ms (~11%), non i ~2s
-- ipotizzati nella diagnosi iniziale. Scomponendo il costo (core_scoped da solo: ~32ms per 1
-- id, ~292ms per 1.505 id — scala bene, NON è un costo fisso per chiamata; l'overhead che
-- scadenze_saldi_autorizzati aggiunge sopra core_scoped invece scala quasi linearmente con
-- il numero di id, circa 1ms/id, quasi certamente dal controllo riga-per-riga —
-- l'anti-join su private.scadenza_saldo_native_read e i controlli sull'antenato/fattura
-- estera) si scopre che il grosso del costo è per-riga e NON per-chiamata: unire gli 8 lotti
-- in uno solo risparmia soprattutto l'overhead fisso di chiamata (perform policy_contract(),
-- pianificazione, ecc. — circa 30-40ms a chiamata × 8 = la differenza osservata), non il
-- costo per-riga, che resta uguale a parità di scadenze totali.
-- Per Demo Azienda 2 questo lascia lo Scadenzario a circa 6,15s su un budget di 8s per
-- `authenticated`: ancora vicino al limite sotto carico. La correzione qui dentro è sicura
-- e va comunque applicata (nessun rischio, nessun controllo di autorizzazione tolto), ma
-- NON risolve da sola il timeout: il costo per-riga dentro scadenze_saldi_autorizzati resta
-- da affrontare separatamente (ottimizzare l'anti-join e i controlli sull'antenato, non
-- oggetto di questa migrazione).
--
-- Cosa cambia, SOLO quantitativo, nessuna logica di autorizzazione toccata:
--   1. private.scadenze_saldi_autorizzati: `cardinality(p_ids)>200` → `cardinality(p_ids)>5000`.
--   2. public.scadenze_saldi_operativi: `(visible.rn-1)/200` → `(visible.rn-1)/5000` nel
--      raggruppamento a lotti.
--
-- Sicurezza verificata (non solo letta, anche provata):
--   - private.scadenze_saldi_policy_contract() (chiamata da scadenze_saldi_autorizzati)
--     controlla SOLO le policy RLS di scadenze/invoices e l'impronta di
--     public.scadenze_incassi_canonici e public.documenti_fiscali_elenco_con_importate:
--     non cita né scadenze_saldi_operativi né il corpo di scadenze_saldi_autorizzati o
--     scadenze_saldi_core_scoped. Letto il suo codice riga per riga: confermato, nessun
--     controllo si rompe con questa modifica. Provato comunque chiamandola subito dopo la
--     correzione: passa.
--   - public.scadenze_saldi_per_id ha un proprio guard `cardinality(p_ids)>200` del tutto
--     indipendente (altro use case: una sola scadenza o poche, non il lotto dello
--     Scadenzario): NON toccato da questa migrazione, resta a 200.
--   - private.scadenze_saldi_core_scoped non ha alcuna assunzione sulla dimensione del
--     lotto (nessun riferimento a 200 nel suo corpo): legge semplicemente gli id passati.
--   - Dati identici prima/dopo: stessa azienda, stesso utente, confronto EXCEPT nei due
--     versi fra "8 chiamate da 200 con la funzione originale" e "1 chiamata da 1.505 con la
--     funzione corretta" → 0 righe di differenza in entrambe le direzioni.
--   - Casi che continuano a funzionare, provati in transazioni annullate:
--     * staff di Demo Azienda 2, chiamata con tutte le 1.505 scadenze in un colpo → 1.505
--       righe (prima falliva con 22023 "Elenco scadenze non valido" sopra le 200).
--     * service_role (trusted_service): bypassa il controllo riga-per-riga ma passa
--       comunque da scadenze_saldi_policy_contract() → passa.
--     * oltre il nuovo limite (5.001 id generati) → ancora rifiutato con 22023, il guard
--       resta attivo, solo la soglia si è spostata.
--   - security_invoker=true sulla vista: invariato (questa è una vista "da proprietario" nel
--     senso di CLAUDE.md solo nella parte che la query NON cambia: filtra per company_id e
--     lettura; qui si mantiene l'opzione originale identica).
--
-- Chi usa questo punto oggi: public.scadenzario_fonti() (ogni caricamento della pagina
-- Scadenzario /azienda/billing di ogni azienda) tramite public.scadenze_saldi_operativi.
-- Nessun'altra edge function o pagina chiama scadenze_saldi_operativi o
-- scadenze_saldi_autorizzati direttamente (verificato con una ricerca nel repository).
--
-- Idempotente: guardia sull'impronta attesa (prima/dopo) della funzione, CREATE OR REPLACE
-- per funzione e vista.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $fix$
declare
  current_hash text;
  known_before text := 'fc4c7bead6514229e18f8c2639785d5b'; -- impronta originale (limite 200)
  known_after  text := '1dbc55f550fa49afca4dad63336f7b0f'; -- impronta dopo questa correzione (limite 5000)
begin
  select md5(prosrc) into current_hash
    from pg_proc where oid = 'private.scadenze_saldi_autorizzati(uuid,uuid[])'::regprocedure;

  if current_hash = known_after then
    -- già applicata (idempotenza): niente da fare sulla funzione
    null;
  elsif current_hash is distinct from known_before then
    raise exception 'private.scadenze_saldi_autorizzati non è nello stato atteso (hash %): correzione non applicata per sicurezza, va rivista a mano', current_hash;
  else
    -- Eseguito via EXECUTE con un corpo non indentato: l'indentazione fa parte di
    -- prosrc, quindi conta per l'impronta md5 verificata sotto. Annidarlo qui dentro
    -- col resto del blocco DO, SENZA questo accorgimento, avrebbe prodotto un'altra
    -- impronta (è successo durante l'applicazione: corretto prima di rilanciare).
    execute $outer$create or replace function private.scadenze_saldi_autorizzati(p_company uuid, p_ids uuid[])
 returns table(id uuid, amount numeric, paid_amount numeric, status text, paid_date date, piano_nc_da_verificare boolean, credit_note_applied boolean, fattura_netto_canonico numeric, fattura_incassato_canonico numeric)
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public'
 set plan_cache_mode to 'force_custom_plan'
as $function$
declare returned integer;trusted_service boolean:=coalesce(current_setting('role',true),'')='service_role';
begin
 if p_company is null or(not trusted_service and(auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated'
 or public.utente_bloccato()is not false)) then raise exception 'Accesso negato'using errcode='42501';end if;
 perform private.scadenze_saldi_policy_contract();
 if p_ids is null or cardinality(p_ids)>5000 or array_position(p_ids,null)is not null
 or cardinality(p_ids)<>(select count(distinct x)from unnest(p_ids)x)then raise exception 'Elenco scadenze non valido'using errcode='22023';end if;
 if cardinality(p_ids)=0 then return;end if;
 if exists(select 1 from unnest(p_ids)wanted(id)where not exists(select 1 from public.scadenze s where s.id=wanted.id and s.company_id=p_company and(trusted_service or private.scadenza_saldo_native_read(s))))then raise exception 'Scadenza non disponibile'using errcode='42501';end if;
 if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id
 where s.id=any(p_ids)and s.company_id=p_company and(i.company_id<>s.company_id
 or(not trusted_service and public.commercial_ancestor_access(i.company_id,to_jsonb(i))is not true)))then raise exception 'Fonte della scadenza non disponibile'using errcode='42501';end if;
 if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id and i.company_id=s.company_id
 where s.id=any(p_ids)and s.company_id=p_company and i.external_provider is not null and exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null))then raise exception 'Identità del documento da verificare'using errcode='42501';end if;
 return query
 select v.id,v.amount::numeric,v.paid_amount::numeric,v.status,v.paid_date,v.piano_nc_da_verificare,v.credit_note_applied,
 i.totale_da_pagare::numeric,i.importo_pagato::numeric
 from private.scadenze_saldi_core_scoped(p_company,p_ids) v
 left join public.documenti_fiscali_elenco_con_importate i on i.id=v.invoice_id and i.company_id=v.company_id and i.origine='importata'and i.deleted_at is null
 where v.company_id=p_company and v.id=any(p_ids)
 and v.piano_nc_da_verificare is not null and v.credit_note_applied is not null;
 get diagnostics returned=row_count;
 if returned<>cardinality(p_ids)then raise exception 'Saldo delle scadenze non verificabile'using errcode='55000';end if;
end
$function$;$outer$;
  end if;

  -- Verifica immediata: l'impronta deve essere quella attesa dopo la correzione, altrimenti
  -- la migrazione non lascia nulla a metà.
  select md5(prosrc) into current_hash
    from pg_proc where oid = 'private.scadenze_saldi_autorizzati(uuid,uuid[])'::regprocedure;
  if current_hash is distinct from known_after then
    raise exception 'private.scadenze_saldi_autorizzati non ha l''impronta attesa dopo la correzione (hash %)', current_hash;
  end if;
end
$fix$;

-- Vista: stesso corpo, solo il raggruppamento a lotti cambia da 200 a 5000.
-- CREATE OR REPLACE VIEW è idempotente di per sé (ridefinisce sempre); manteniamo
-- l'opzione security_invoker=true, invariata.
create or replace view public.scadenze_saldi_operativi with (security_invoker=true) as
 SELECT s.id,
    c.company_id,
    s.tipo,
    s.direction,
    s.description,
    d.amount::numeric(12,2) AS amount,
    s.due_date,
    d.status,
    d.paid_amount::numeric(12,2) AS paid_amount,
    d.paid_date,
    s.payment_method,
    s.invoice_id,
    s.order_id,
    s.supplier_id,
    s.cost_id,
    s.contact_id,
    s.notes,
    s.is_recurring,
    s.recurrence_rule,
    s.created_by,
    s.created_at,
    s.updated_at,
    s.order_item_id,
    s.prima_nota_entry_id,
    s.alert_days_before,
    s.alert_sent_at,
    s.is_auto_generated,
    s.auto_source,
    s.email_id,
    s.email_documento_estratto_id,
    s.is_previsionale,
    s.ticket_id,
    s.rata_numero,
    s.fattura_ricevuta_id,
    d.piano_nc_da_verificare,
    d.credit_note_applied,
    d.fattura_netto_canonico,
    d.fattura_incassato_canonico
   FROM ( SELECT DISTINCT scadenze.company_id
           FROM scadenze) c
     CROSS JOIN LATERAL ( WITH visible AS MATERIALIZED (
                 SELECT raw_1.id,
                    raw_1.company_id,
                    raw_1.tipo,
                    raw_1.direction,
                    raw_1.description,
                    raw_1.amount,
                    raw_1.due_date,
                    raw_1.status,
                    raw_1.paid_amount,
                    raw_1.paid_date,
                    raw_1.payment_method,
                    raw_1.invoice_id,
                    raw_1.order_id,
                    raw_1.supplier_id,
                    raw_1.cost_id,
                    raw_1.contact_id,
                    raw_1.notes,
                    raw_1.is_recurring,
                    raw_1.recurrence_rule,
                    raw_1.created_by,
                    raw_1.created_at,
                    raw_1.updated_at,
                    raw_1.order_item_id,
                    raw_1.prima_nota_entry_id,
                    raw_1.alert_days_before,
                    raw_1.alert_sent_at,
                    raw_1.is_auto_generated,
                    raw_1.auto_source,
                    raw_1.email_id,
                    raw_1.email_documento_estratto_id,
                    raw_1.is_previsionale,
                    raw_1.ticket_id,
                    raw_1.rata_numero,
                    raw_1.fattura_ricevuta_id,
                    row_number() OVER (ORDER BY raw_1.id) AS rn
                   FROM scadenze raw_1
                  WHERE raw_1.company_id = c.company_id
                ), chunks AS MATERIALIZED (
                 SELECT (visible.rn - 1) / 5000 AS gruppo,
                    array_agg(visible.id ORDER BY visible.id) AS ids
                   FROM visible
                  GROUP BY ((visible.rn - 1) / 5000)
                ), economic AS MATERIALIZED (
                 SELECT dto_1.id,
                    dto_1.amount,
                    dto_1.paid_amount,
                    dto_1.status,
                    dto_1.paid_date,
                    dto_1.piano_nc_da_verificare,
                    dto_1.credit_note_applied,
                    dto_1.fattura_netto_canonico,
                    dto_1.fattura_incassato_canonico
                   FROM chunks chunk
                     CROSS JOIN LATERAL private.scadenze_saldi_autorizzati(c.company_id, chunk.ids) dto_1(id, amount, paid_amount, status, paid_date, piano_nc_da_verificare, credit_note_applied, fattura_netto_canonico, fattura_incassato_canonico)
                )
         SELECT raw.id,
            raw.company_id,
            raw.tipo,
            raw.direction,
            raw.description,
            raw.amount,
            raw.due_date,
            raw.status,
            raw.paid_amount,
            raw.paid_date,
            raw.payment_method,
            raw.invoice_id,
            raw.order_id,
            raw.supplier_id,
            raw.cost_id,
            raw.contact_id,
            raw.notes,
            raw.is_recurring,
            raw.recurrence_rule,
            raw.created_by,
            raw.created_at,
            raw.updated_at,
            raw.order_item_id,
            raw.prima_nota_entry_id,
            raw.alert_days_before,
            raw.alert_sent_at,
            raw.is_auto_generated,
            raw.auto_source,
            raw.email_id,
            raw.email_documento_estratto_id,
            raw.is_previsionale,
            raw.ticket_id,
            raw.rata_numero,
            raw.fattura_ricevuta_id,
            raw.rn,
            dto.amount AS net_amount,
            dto.paid_amount AS net_paid_amount,
            dto.status AS net_status,
            dto.paid_date AS net_paid_date,
            dto.piano_nc_da_verificare,
            dto.credit_note_applied,
            dto.fattura_netto_canonico,
            dto.fattura_incassato_canonico
           FROM visible raw
             JOIN economic dto ON dto.id = raw.id) s
     CROSS JOIN LATERAL ( SELECT s.net_amount AS amount,
            s.net_paid_amount AS paid_amount,
            s.net_status AS status,
            s.net_paid_date AS paid_date,
            s.piano_nc_da_verificare,
            s.credit_note_applied,
            s.fattura_netto_canonico,
            s.fattura_incassato_canonico) d;
