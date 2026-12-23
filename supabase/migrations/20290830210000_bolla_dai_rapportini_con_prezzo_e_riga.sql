-- La bolla di entrata nata dai rapportini nasceva senza prezzo e senza riga di contratto.
--
-- `ddt_righe` ha già `prezzo_unitario`, `importo` e `order_item_id`: la regolarizzazione non ne
-- riempiva nessuno. Conseguenza (09/12/2026): quel materiale risultava consegnato ma valeva zero,
-- e restava zero finché qualcuno non agganciava a mano una fattura fornitore a quel DDT. Un DDT
-- non è un costo per costruzione — nell'economia della commessa `ddt_righe` non compare affatto —
-- ma senza valore non si può nemmeno dire QUANTO manca da fatturare: `riconciliaDdtDiretto` si
-- ferma su «Valore della bolla da completare», che è il caso di tutte queste bolle.
--
-- Adesso chi regolarizza può dire il prezzo (lo sa: è sulla bolla del fornitore) e la riga di
-- contratto, che il pannello riconosce da sé quando il nome somiglia. Nessuno dei due è
-- obbligatorio: senza prezzo la bolla si fa come prima, perché registrare la merce arrivata resta
-- più importante che saperne subito il valore.
--
-- Il prezzo NON diventa un costo da solo: il costo arriva con la fattura, come per ogni altra
-- bolla. Qui si rende solo possibile dire «consegnato 1.240 €, fatturato 0».
--
-- La firma non cambia: `p_righe` è JSON. Attenzione ai DEFAULT dei tre parametri finali: senza,
-- la CREATE OR REPLACE è rifiutata con 42P13. I due corpi (RLS e legacy) si sostituiscono entrambi.
--
-- Provato il 09/12/2026 su DEMO2-0025, impersonando un utente dell'ufficio, in transazioni
-- annullate: con prezzo 8,90 su 10 unità la riga nasce con importo 89,00 e la riga di contratto
-- agganciata; senza prezzo la bolla si fa lo stesso. Le prove vanno in transazioni separate: la
-- prima regolarizzazione consuma le righe, e le successive non troverebbero più niente da fare.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $migr$ begin
  -- Il numero è l'OID della funzione pubblica: cambia da database a database, quindi si calcola.
  execute replace($def$
create or replace function private.commercial_raw_rpc_@ID@(
  p_order_id uuid, p_righe jsonb, p_azione text,
  p_supplier_id uuid default null, p_numero text default null, p_data date default null)
returns uuid language plpgsql security definer set search_path to '' as $fn$
declare
  v_company uuid; v_ddt uuid; v_riga record; v_pos integer := 0; v_tutte record;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id and o.deleted_at is null;
  if v_company is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or auth.uid() is null
     or not public.puo_vedere_commessa(p_order_id)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company) then
    raise exception 'Non hai il permesso' using errcode = '42501';
  end if;
  if p_azione not in ('bolla', 'ignora') then raise exception 'Azione sconosciuta' using errcode = '22023'; end if;
  if jsonb_typeof(p_righe) <> 'array' or jsonb_array_length(p_righe) = 0 then raise exception 'Scegli almeno un materiale' using errcode = '22023'; end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = p_supplier_id and s.company_id = v_company) then
    raise exception 'Fornitore di un''altra azienda' using errcode = '42501';
  end if;

  if p_azione = 'bolla' then
    insert into public.ddt_ricezione (company_id, numero_ddt, data_ricezione, stato, order_id, supplier_id, destinazione, source, note, created_by)
    values (v_company, coalesce(nullif(btrim(p_numero), ''), 'Da rapportini ' || to_char(coalesce(p_data, current_date), 'DD/MM/YYYY')),
            coalesce(p_data, current_date), 'ricevuto', p_order_id, p_supplier_id, 'cantiere', 'manual', 'Materiali usati in cantiere, dai rapportini', auth.uid())
    returning id into v_ddt;
  end if;

  for v_riga in select (e->>'rapportino_id')::uuid as rid, e->>'chiave' as chiave,
                       nullif(e->>'order_item_id', '')::uuid as riga_contratto,
                       case when e->>'prezzo_unitario' ~ '^[0-9]+([.][0-9]+)?$' then (e->>'prezzo_unitario')::numeric end as prezzo
                  from jsonb_array_elements(p_righe) e loop
    select * into v_tutte from public.materiali_da_regolarizzare(p_order_id) c where c.rapportino_id = v_riga.rid and c.chiave = v_riga.chiave limit 1;
    if v_tutte.rapportino_id is null then continue; end if;
    -- La riga di contratto la sceglie l'ufficio: deve essere di QUESTA commessa.
    if v_riga.riga_contratto is not null and not exists (
         select 1 from public.order_items oi where oi.id = v_riga.riga_contratto and oi.order_id = p_order_id) then
      raise exception 'La riga di contratto scelta per % non è di questa commessa', v_tutte.nome using errcode = '42501';
    end if;
    if p_azione = 'bolla' then
      v_pos := v_pos + 1;
      insert into public.ddt_righe (company_id, ddt_ricezione_id, posizione, descrizione, unita_misura, quantita,
                                    prezzo_unitario, importo, order_item_id, origine, note)
      values (v_company, v_ddt, v_pos, v_tutte.nome, v_tutte.unita, v_tutte.quantita,
              v_riga.prezzo,
              case when v_riga.prezzo is not null and v_tutte.quantita is not null
                   then round(v_tutte.quantita * v_riga.prezzo, 2) end,
              v_riga.riga_contratto, 'manuale', 'Dal rapportino del ' || to_char(v_tutte.data_lavoro, 'DD/MM/YYYY'));
    end if;
    insert into public.rapportino_materiali_regolarizzati (rapportino_id, chiave, ddt_ricezione_id, ignorato)
    values (v_riga.rid, v_riga.chiave, v_ddt, p_azione = 'ignora') on conflict do nothing;
  end loop;
  return v_ddt;
end;
$fn$
$def$, '@ID@', ('public.materiali_regolarizza(uuid,jsonb,text,uuid,text,date)'::regprocedure::oid)::text);
end $migr$;

do $migr$ begin
  -- Il numero è l'OID della funzione pubblica: cambia da database a database, quindi si calcola.
  execute replace($def$
create or replace function private.commercial_rls_rpc_@ID@(
  p_order_id uuid, p_righe jsonb, p_azione text,
  p_supplier_id uuid default null, p_numero text default null, p_data date default null)
returns uuid language plpgsql set search_path to '' as $fn$
declare
  v_company uuid; v_ddt uuid; v_riga record; v_pos integer := 0; v_tutte record;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id and o.deleted_at is null;
  if v_company is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or auth.uid() is null
     or not public.puo_vedere_commessa(p_order_id)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company) then
    raise exception 'Non hai il permesso' using errcode = '42501';
  end if;
  if p_azione not in ('bolla', 'ignora') then raise exception 'Azione sconosciuta' using errcode = '22023'; end if;
  if jsonb_typeof(p_righe) <> 'array' or jsonb_array_length(p_righe) = 0 then raise exception 'Scegli almeno un materiale' using errcode = '22023'; end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = p_supplier_id and s.company_id = v_company) then
    raise exception 'Fornitore di un''altra azienda' using errcode = '42501';
  end if;

  if p_azione = 'bolla' then
    insert into public.ddt_ricezione (company_id, numero_ddt, data_ricezione, stato, order_id, supplier_id, destinazione, source, note, created_by)
    values (v_company, coalesce(nullif(btrim(p_numero), ''), 'Da rapportini ' || to_char(coalesce(p_data, current_date), 'DD/MM/YYYY')),
            coalesce(p_data, current_date), 'ricevuto', p_order_id, p_supplier_id, 'cantiere', 'manual', 'Materiali usati in cantiere, dai rapportini', auth.uid())
    returning id into v_ddt;
  end if;

  for v_riga in select (e->>'rapportino_id')::uuid as rid, e->>'chiave' as chiave,
                       nullif(e->>'order_item_id', '')::uuid as riga_contratto,
                       case when e->>'prezzo_unitario' ~ '^[0-9]+([.][0-9]+)?$' then (e->>'prezzo_unitario')::numeric end as prezzo
                  from jsonb_array_elements(p_righe) e loop
    select * into v_tutte from public.materiali_da_regolarizzare(p_order_id) c where c.rapportino_id = v_riga.rid and c.chiave = v_riga.chiave limit 1;
    if v_tutte.rapportino_id is null then continue; end if;
    if v_riga.riga_contratto is not null and not exists (
         select 1 from public.order_items oi where oi.id = v_riga.riga_contratto and oi.order_id = p_order_id) then
      raise exception 'La riga di contratto scelta per % non è di questa commessa', v_tutte.nome using errcode = '42501';
    end if;
    if p_azione = 'bolla' then
      v_pos := v_pos + 1;
      insert into public.ddt_righe (company_id, ddt_ricezione_id, posizione, descrizione, unita_misura, quantita,
                                    prezzo_unitario, importo, order_item_id, origine, note)
      values (v_company, v_ddt, v_pos, v_tutte.nome, v_tutte.unita, v_tutte.quantita,
              v_riga.prezzo,
              case when v_riga.prezzo is not null and v_tutte.quantita is not null
                   then round(v_tutte.quantita * v_riga.prezzo, 2) end,
              v_riga.riga_contratto, 'manuale', 'Dal rapportino del ' || to_char(v_tutte.data_lavoro, 'DD/MM/YYYY'));
    end if;
    insert into public.rapportino_materiali_regolarizzati (rapportino_id, chiave, ddt_ricezione_id, ignorato)
    values (v_riga.rid, v_riga.chiave, v_ddt, p_azione = 'ignora') on conflict do nothing;
  end loop;
  return v_ddt;
end;
$fn$
$def$, '@ID@', ('public.materiali_regolarizza(uuid,jsonb,text,uuid,text,date)'::regprocedure::oid)::text);
end $migr$;
