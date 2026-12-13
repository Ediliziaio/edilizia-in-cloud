-- La libreria di settore dei moduli di cantiere e la proposta al momento giusto (08/12/2026, lotto 7 del
-- piano docs/piano-personalizzazione-rapportini-rendiconti-20261208.md, lacuna M8).
--
-- Perché nel database e non nel codice: i modelli di settore sono testo che cambia col mestiere, non con
-- il programma. Chi cura la piattaforma deve poter correggere un'etichetta o aggiungere «Movimento terra»
-- senza un rilascio. Nel codice resta solo la copia di scorta (src/lib/campo/moduliPreset.ts), che vale
-- quando la tabella non si legge: senza di essa l'editor resterebbe senza modelli di partenza.
--
-- Misura dell'08/12/2026 che motiva questo lotto: 58 aziende, 3 con un modulo di rapportino, 2 con un
-- modulo di verbale, 48 rapportini su 4.445 con campi propri. Settori dichiarati in anagrafica: altro 27,
-- ristrutturazioni 13, serramenti 8, fotovoltaico 7, bagni 2, infissi 1 (tetti e pittura: nessuna).
-- Solo 10 aziende su 58 hanno almeno un rapportino: la proposta va dove i rapportini si leggono.
--
-- Idempotente. Niente di quello che c'è qui tocca `moduli_cantiere`, `moduli_cantiere_salva` o
-- `modulo_rapportino_per_ordine`: è tutto additivo, e convive con un modulo per azienda come con più.

-- ── 1. La libreria ──────────────────────────────────────────────────────────
-- Contenuto di piattaforma, non di un'azienda: nessun company_id, lo legge chi è autenticato.
create table if not exists public.moduli_cantiere_libreria (
  id uuid primary key default gen_random_uuid(),
  codice text not null unique check (codice ~ '^[a-z0-9_]{2,40}$'),
  tipo text not null check (tipo in ('rapportino', 'verbale')),
  nome text not null check (btrim(nome) <> '' and length(nome) <= 80),
  descrizione text check (length(descrizione) <= 300),
  -- I settori dell'anagrafica (company_sector) a cui proporlo. Vuoto = nella libreria ma non proposto.
  settori text[] not null default '{}',
  schema jsonb not null check (jsonb_typeof(schema) = 'object' and pg_column_size(schema) <= 65536),
  ordine integer not null default 100,
  attivo boolean not null default true,
  -- Arrivato con una migrazione: si può spegnere e correggere, non cancellare.
  di_sistema boolean not null default false,
  aggiornato_il timestamptz not null default now(),
  aggiornato_da uuid references auth.users(id) on delete set null
);
create index if not exists moduli_cantiere_libreria_tipo on public.moduli_cantiere_libreria (tipo, ordine) where attivo;

alter table public.moduli_cantiere_libreria enable row level security;
drop policy if exists moduli_cantiere_libreria_lettura on public.moduli_cantiere_libreria;
create policy moduli_cantiere_libreria_lettura on public.moduli_cantiere_libreria for select to authenticated
  using (attivo or public.utente_super_admin());
grant select on public.moduli_cantiere_libreria to authenticated;
revoke insert, update, delete on public.moduli_cantiere_libreria from authenticated, anon;

-- ── 2. La proposta: quando, a chi, e il «no» una volta per tutte ────────────
create table if not exists public.moduli_cantiere_proposta (
  company_id uuid primary key references public.companies(id) on delete cascade,
  rifiutata_il timestamptz not null default now(),
  rifiutata_da uuid references auth.users(id) on delete set null
);
alter table public.moduli_cantiere_proposta enable row level security;
drop policy if exists moduli_cantiere_proposta_lettura on public.moduli_cantiere_proposta;
create policy moduli_cantiere_proposta_lettura on public.moduli_cantiere_proposta for select to authenticated
  using (not (select public.utente_bloccato())
         and public.has_permission_for_company((select auth.uid()), 'can_view_settings_orders', company_id));
grant select on public.moduli_cantiere_proposta to authenticated;
revoke insert, update, delete on public.moduli_cantiere_proposta from authenticated, anon;

-- Cosa proporre a questa azienda, deciso dal server: il settore sta in anagrafica, il conto dei
-- rapportini è un conto vero, e la proposta si vede solo a chi può accettarla.
create or replace function public.modulo_cantiere_proposta(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_settore text;
  v_rapportini integer;
  v_ha_modulo boolean;
  v_rifiutata boolean;
  v_modelli jsonb;
begin
  if auth.uid() is null or public.utente_bloccato()
     or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id), false) then
    return jsonb_build_object('proponi', false);
  end if;
  select c.sector::text into v_settore from public.companies c where c.id = p_company_id and c.deleted_at is null;
  if v_settore is null and not exists (select 1 from public.companies where id = p_company_id and deleted_at is null) then
    return jsonb_build_object('proponi', false);
  end if;
  select count(*) into v_rapportini from public.campo_rapportini r where r.company_id = p_company_id;
  select exists (select 1 from public.moduli_cantiere m
                  where m.company_id = p_company_id and m.tipo = 'rapportino' and m.deleted_at is null)
    into v_ha_modulo;
  select exists (select 1 from public.moduli_cantiere_proposta where company_id = p_company_id) into v_rifiutata;
  -- Prima i modelli del settore dichiarato, poi gli altri: l'azienda vede il suo in testa.
  select coalesce(jsonb_agg(jsonb_build_object('codice', l.codice, 'nome', l.nome, 'descrizione', l.descrizione,
                                               'del_settore', l.settori @> array[coalesce(v_settore, '')])
                            order by (l.settori @> array[coalesce(v_settore, '')]) desc, l.ordine, l.nome), '[]'::jsonb)
    into v_modelli
    from public.moduli_cantiere_libreria l where l.tipo = 'rapportino' and l.attivo;
  return jsonb_build_object(
    'proponi', not v_ha_modulo and not v_rifiutata and v_rapportini > 0 and jsonb_array_length(v_modelli) > 0,
    'settore', v_settore, 'rapportini', v_rapportini, 'ha_modulo', v_ha_modulo, 'rifiutata', v_rifiutata,
    'modelli', v_modelli);
end $$;
revoke all on function public.modulo_cantiere_proposta(uuid) from public, anon;
grant execute on function public.modulo_cantiere_proposta(uuid) to authenticated;

-- «No grazie»: una volta per tutte, e si può ripensarci togliendo la riga dalle impostazioni.
create or replace function public.modulo_cantiere_proposta_rifiuta(p_company_id uuid, p_rifiuta boolean default true)
returns boolean language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.utente_bloccato() then
    raise exception using errcode = '42501', message = 'Sessione non autorizzata.';
  end if;
  perform public.assert_company_access(p_company_id);
  if public.utente_sola_lettura(p_company_id)
     or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id), false) then
    raise exception using errcode = '42501', message = 'Non puoi cambiare queste impostazioni.';
  end if;
  if coalesce(p_rifiuta, true) then
    insert into public.moduli_cantiere_proposta (company_id, rifiutata_da) values (p_company_id, auth.uid())
    on conflict (company_id) do update set rifiutata_il = now(), rifiutata_da = auth.uid();
  else
    delete from public.moduli_cantiere_proposta where company_id = p_company_id;
  end if;
  return coalesce(p_rifiuta, true);
end $$;
revoke all on function public.modulo_cantiere_proposta_rifiuta(uuid, boolean) from public, anon;
grant execute on function public.modulo_cantiere_proposta_rifiuta(uuid, boolean) to authenticated;

-- ── 3. La libreria la cura la piattaforma ───────────────────────────────────
create or replace function public.moduli_cantiere_libreria_salva(
  p_id uuid, p_codice text, p_tipo text, p_nome text, p_descrizione text,
  p_settori text[], p_schema jsonb, p_ordine integer default 100, p_attivo boolean default true)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid := p_id;
begin
  if not public.admin_ha_uno_di(array['can_manage_admins']) then
    raise exception 'Permesso negato: la libreria la cura chi gestisce la piattaforma' using errcode = '42501';
  end if;
  if p_tipo not in ('rapportino', 'verbale') then
    raise exception 'Tipo di modulo non valido.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_schema) is distinct from 'object' or jsonb_typeof(p_schema->'campi') is distinct from 'array' then
    raise exception 'Modello non valido.' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.moduli_cantiere_libreria (codice, tipo, nome, descrizione, settori, schema, ordine, attivo, aggiornato_da)
    values (lower(btrim(p_codice)), p_tipo, btrim(p_nome), nullif(btrim(coalesce(p_descrizione, '')), ''),
            coalesce(p_settori, '{}'), p_schema, coalesce(p_ordine, 100), coalesce(p_attivo, true), auth.uid())
    returning id into v_id;
  else
    update public.moduli_cantiere_libreria
       set tipo = p_tipo, nome = btrim(p_nome), descrizione = nullif(btrim(coalesce(p_descrizione, '')), ''),
           settori = coalesce(p_settori, '{}'), schema = p_schema, ordine = coalesce(p_ordine, 100),
           attivo = coalesce(p_attivo, true), aggiornato_il = now(), aggiornato_da = auth.uid()
     where id = v_id;
    if not found then raise exception 'Modello non trovato.' using errcode = 'P0002'; end if;
  end if;
  insert into public.admin_audit_log (user_id, action, target_type, target_id, details)
  values (auth.uid(), case when p_id is null then 'libreria_modulo_crea' else 'libreria_modulo_modifica' end,
          'moduli_cantiere_libreria', v_id::text,
          jsonb_build_object('codice', lower(btrim(p_codice)), 'tipo', p_tipo, 'nome', btrim(p_nome), 'attivo', coalesce(p_attivo, true)));
  return v_id;
end $$;
revoke all on function public.moduli_cantiere_libreria_salva(uuid, text, text, text, text, text[], jsonb, integer, boolean) from public, anon;
grant execute on function public.moduli_cantiere_libreria_salva(uuid, text, text, text, text, text[], jsonb, integer, boolean) to authenticated;

-- Un modello di sistema non si cancella: si spegne, così chi lo ha già adottato sa da dove veniva.
create or replace function public.moduli_cantiere_libreria_elimina(p_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare v_sistema boolean; v_codice text;
begin
  if not public.admin_ha_uno_di(array['can_manage_admins']) then
    raise exception 'Permesso negato: la libreria la cura chi gestisce la piattaforma' using errcode = '42501';
  end if;
  select di_sistema, codice into v_sistema, v_codice from public.moduli_cantiere_libreria where id = p_id;
  if not found then raise exception 'Modello non trovato.' using errcode = 'P0002'; end if;
  if v_sistema then
    update public.moduli_cantiere_libreria set attivo = false, aggiornato_il = now(), aggiornato_da = auth.uid() where id = p_id;
  else
    delete from public.moduli_cantiere_libreria where id = p_id;
  end if;
  insert into public.admin_audit_log (user_id, action, target_type, target_id, details)
  values (auth.uid(), case when v_sistema then 'libreria_modulo_spegni' else 'libreria_modulo_elimina' end,
          'moduli_cantiere_libreria', p_id::text, jsonb_build_object('codice', v_codice));
  return true;
end $$;
revoke all on function public.moduli_cantiere_libreria_elimina(uuid) from public, anon;
grant execute on function public.moduli_cantiere_libreria_elimina(uuid) to authenticated;

-- ── 4. I modelli di partenza ────────────────────────────────────────────────
-- `on conflict do nothing`: una correzione fatta dall'area superadmin non torna indietro al prossimo
-- deploy. Gli stessi codici stanno in src/lib/campo/moduliPreset.ts come copia di scorta.
-- I settori sono quelli dell'enum company_sector: serramenti, infissi, bagni, tetti, fotovoltaico,
-- pittura, ristrutturazioni, altro. «Impianti» e «Movimento terra» non sono settori dichiarabili:
-- restano in libreria, da scegliere a mano.
insert into public.moduli_cantiere_libreria (codice, tipo, nome, descrizione, settori, schema, ordine, di_sistema) values
('edile', 'rapportino', 'Edile e ristrutturazioni',
 'Sicurezza del cantiere e problemi del giorno: il minimo che serve a chi legge il rapportino domani.',
 array['ristrutturazioni', 'altro'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[
   {"chiave":"sicurezza_verificata","etichetta":"Sicurezza verificata","tipo":"boolean","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"problemi_riscontrati","etichetta":"Problemi riscontrati","tipo":"textarea","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"}]}'::jsonb, 10, true),
('serramenti', 'rapportino', 'Serramenti e infissi',
 'Pezzi posati per fase, misure da ricontrollare e sigillatura: quello che il cliente chiede al collaudo.',
 array['serramenti', 'infissi'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[
   {"chiave":"pezzi_posati","etichetta":"Pezzi posati","tipo":"number","unita":"pz","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"fase","stampa":"interno"},
   {"chiave":"misure_da_ricontrollare","etichetta":"Misure da ricontrollare","tipo":"textarea","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"sigillatura_eseguita","etichetta":"Sigillatura eseguita","tipo":"boolean","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"}]}'::jsonb, 20, true),
('impianti', 'rapportino', 'Impianti',
 'Prova, esito e codice dell''impianto: il rapportino diventa la traccia delle verifiche.',
 '{}',
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[
   {"chiave":"prova_eseguita","etichetta":"Prova eseguita","tipo":"boolean","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"esito_prova","etichetta":"Esito prova","tipo":"select","opzioni":["Positivo","Negativo","Da ripetere"],"obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"codice_impianto","etichetta":"Codice impianto","tipo":"text","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"}]}'::jsonb, 30, true),
('fotovoltaico', 'rapportino', 'Fotovoltaico',
 'Moduli posati, stringhe collegate, messa a terra e prova dell''inverter: i numeri che vanno nel collaudo.',
 array['fotovoltaico'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[
   {"chiave":"moduli_posati","etichetta":"Moduli posati","tipo":"number","unita":"pz","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"fase","stampa":"cliente"},
   {"chiave":"stringhe_collegate","etichetta":"Stringhe collegate","tipo":"number","obbligatorio":false,"chi":"capo","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"messa_a_terra_verificata","etichetta":"Messa a terra verificata","tipo":"boolean","obbligatorio":false,"chi":"capo","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"prova_inverter","etichetta":"Prova inverter","tipo":"select","opzioni":["Positiva","Negativa","Da ripetere"],"obbligatorio":false,"chi":"capo","ditte":"tutti","quando":"fine_lavori","livello":"rapportino","stampa":"cliente"}]}'::jsonb, 40, true),
('bagni', 'rapportino', 'Bagni e interni',
 'Demolizione, impianti sotto traccia, sanitari posati e protezione degli ambienti del cliente.',
 array['bagni'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[
   {"chiave":"demolizione_completata","etichetta":"Demolizione completata","tipo":"boolean","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"impianti_sotto_traccia","etichetta":"Impianti sotto traccia","tipo":"multiselect","opzioni":["Idraulico","Elettrico","Nessuno"],"obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"sanitari_posati","etichetta":"Sanitari posati","tipo":"number","unita":"pz","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"protezione_ambienti","etichetta":"Protezione degli ambienti","tipo":"boolean","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"cliente"}]}'::jsonb, 50, true),
('tetti', 'rapportino', 'Tetti e coperture',
 'Metri quadri coperti per fase, ponteggio e linea vita: la sicurezza in quota scritta ogni giorno.',
 array['tetti'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[
   {"chiave":"mq_coperti","etichetta":"Metri quadri coperti","tipo":"number","unita":"m²","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"fase","stampa":"interno"},
   {"chiave":"ponteggio_verificato","etichetta":"Ponteggio verificato","tipo":"boolean","obbligatorio":false,"chi":"capo","ditte":"tutti","quando":"giornaliero","livello":"rapportino","stampa":"interno"},
   {"chiave":"linea_vita_agganciata","etichetta":"Linea vita agganciata","tipo":"boolean","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"giornaliero","livello":"rapportino","stampa":"interno"}]}'::jsonb, 60, true),
('pittura', 'rapportino', 'Pittura e finiture',
 'Metri quadri trattati, mani applicate e prodotto usato: il consuntivo di una tinteggiatura.',
 array['pittura'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[
   {"chiave":"mq_trattati","etichetta":"Metri quadri trattati","tipo":"number","unita":"m²","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"fase","stampa":"interno"},
   {"chiave":"mani_applicate","etichetta":"Mani applicate","tipo":"number","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"prodotto_usato","etichetta":"Prodotto usato","tipo":"text","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"}]}'::jsonb, 70, true),
('movimento_terra', 'rapportino', 'Movimento terra e scavi',
 'Metri cubi scavati per fase, materiale portato via e viaggi: il rapportino che regge il computo.',
 '{}',
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[
   {"chiave":"mc_scavati","etichetta":"Metri cubi scavati","tipo":"number","unita":"m³","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"fase","stampa":"interno"},
   {"chiave":"materiale_trasportato","etichetta":"Materiale trasportato","tipo":"text","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"},
   {"chiave":"viaggi","etichetta":"Viaggi","tipo":"number","unita":"nr","obbligatorio":false,"chi":"tutti","ditte":"tutti","quando":"sempre","livello":"rapportino","stampa":"interno"}]}'::jsonb, 80, true),
('verbale_generico', 'verbale', 'Collaudo generico', 'Quattro voci che valgono su qualunque lavoro.', array['altro', 'ristrutturazioni'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[],"dal_cantiere":true,"voci":["Lavorazioni previste e finiture","Funzionamento delle parti installate","Pulizia e ripristino degli ambienti","Documenti e istruzioni consegnati"]}'::jsonb, 110, true),
('verbale_serramenti', 'verbale', 'Collaudo serramenti', 'Ante, guarnizioni, sigillature, vetri e ferramenta.', array['serramenti', 'infissi'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[],"dal_cantiere":true,"voci":["Apertura e chiusura ante","Tenuta e guarnizioni","Sigillature e finiture","Vetri integri","Ferramenta e maniglie","Documenti e istruzioni consegnati"]}'::jsonb, 120, true),
('verbale_fotovoltaico', 'verbale', 'Collaudo fotovoltaico', 'Moduli, quadri, inverter, terra e monitoraggio.', array['fotovoltaico'],
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[],"dal_cantiere":true,"voci":["Moduli e fissaggi","Quadri e protezioni","Inverter in funzione","Messa a terra","Monitoraggio attivo","Documenti e istruzioni consegnati"]}'::jsonb, 130, true),
('verbale_impianti', 'verbale', 'Collaudo impianti', 'Funzionamento, tenuta, regolazioni e consegna.', '{}',
 '{"formato":1,"blocchi":{"fasi":true,"materiali":true,"mezzi":true,"foto":true,"straordinario":true,"avanzamento":true},"campi":[],"dal_cantiere":true,"voci":["Prova di funzionamento","Prova di tenuta","Regolazioni e parametri","Pulizia e ripristino degli ambienti","Documenti e istruzioni consegnati"]}'::jsonb, 140, true)
on conflict (codice) do nothing;
