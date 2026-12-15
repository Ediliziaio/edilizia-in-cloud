set local lock_timeout='3s';
set local statement_timeout='30s';
alter table public.tickets add column if not exists piano_visita_id uuid references public.piani_manutenzione(id) on delete set null;
create unique index if not exists visita_aperta_per_piano on public.tickets(company_id,piano_visita_id)
 where piano_visita_id is not null and status not in ('risolto','chiuso','annullato','preventivo_rifiutato','da_fatturare');

create or replace function public.pianifica_visita(p_azienda uuid,p_piano uuid,p_data timestamptz,p_tecnico uuid,p_scadenza date)
returns uuid language plpgsql security invoker set search_path='' as $$
declare piano public.piani_manutenzione; cliente uuid; risultato uuid;
begin
 if auth.uid() is null or p_data is null or p_data<=now() then raise exception 'Scegli una data e ora future'; end if;
 select * into piano from public.piani_manutenzione where company_id=p_azienda and id=p_piano and attivo for update;
 if not found or piano.prossima_scadenza is distinct from p_scadenza then raise exception 'Ricarica il piano prima di pianificare'; end if;
 select customer_id into cliente from public.impianti_cliente where company_id=p_azienda and id=piano.impianto_id and attivo;
 if cliente is null then raise exception 'Impianto o cliente non disponibile'; end if;
 if p_tecnico is not null and not exists(select 1 from public.staff_permissions where company_id=p_azienda and user_id=p_tecnico) then raise exception 'Tecnico non disponibile'; end if;
 select id into risultato from public.tickets where company_id=p_azienda and piano_visita_id=p_piano and status not in ('risolto','chiuso','annullato','preventivo_rifiutato','da_fatturare');
 if found then return risultato; end if;
 insert into public.tickets(company_id,customer_id,subject,tipo,status,priority,assigned_to,impianto_id,piano_visita_id,data_intervento_prevista)
 values(p_azienda,cliente,'Manutenzione programmata: '||piano.titolo,'intervento','programmato','normale',p_tecnico,piano.impianto_id,p_piano,p_data)
 returning id into risultato;
 return risultato;
end $$;
revoke all on function public.pianifica_visita(uuid,uuid,timestamptz,uuid,date) from public,anon;
grant execute on function public.pianifica_visita(uuid,uuid,timestamptz,uuid,date) to authenticated;

-- File già caricato. Firma, esito ed eventuale visita vengono confermati insieme.
create or replace function public.firma_visita(p_azienda uuid,p_ticket uuid,p_rapporto uuid,p_completo boolean,p_piano uuid,p_dati jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare lavoro public.tickets; rapporto public.rapportini_intervento;
begin
 if auth.uid() is null or p_completo is null or nullif(p_dati->>'firma_tecnico_url','') is null then raise exception 'Firma richiesta'; end if;
 select * into lavoro from public.tickets where id=p_ticket and company_id=p_azienda for update;
 if not found then raise exception 'Intervento non disponibile'; end if;
 select * into rapporto from public.rapportini_intervento where id=p_rapporto and company_id=p_azienda and ticket_id=p_ticket for update;
 if not found then raise exception 'Rapportino non disponibile'; end if;
 if rapporto.stato='firmato' and rapporto.firma_tecnico_url=p_dati->>'firma_tecnico_url' then return p_rapporto; end if;
 if rapporto.stato is distinct from 'bozza' or rapporto.firma_tecnico_url is not null or
 (rapporto.impianto_id is not null and rapporto.impianto_id is distinct from lavoro.impianto_id)
 then raise exception 'Rapportino cambiato. Ricarica la scheda'; end if;
 if lavoro.status in ('annullato','chiuso') then raise exception 'Intervento chiuso o annullato'; end if;
 if p_completo and lavoro.piano_visita_id is not null and p_piano is distinct from lavoro.piano_visita_id then raise exception 'Verifica il piano collegato'; end if;
 if (p_dati->>'ore_lavoro_effettive')::numeric < 0 then raise exception 'Ore non valide'; end if;
 update public.rapportini_intervento set impianto_id=lavoro.impianto_id,
 materiali_usati=case when p_dati ? 'materiali_usati' then coalesce(rapporto.materiali_usati,'[]'::jsonb) || (p_dati->'materiali_usati') else rapporto.materiali_usati end,
 firma_tecnico_url=p_dati->>'firma_tecnico_url',firmato_tecnico_at=now(),
 note_chiusura=p_dati->>'note_chiusura',ore_lavoro_effettive=(p_dati->>'ore_lavoro_effettive')::numeric,
 coordinatore_gps=nullif(p_dati->'coordinatore_gps','null'::jsonb),stato_chiusura='firmato',stato='firmato'
 where id=p_rapporto and company_id=p_azienda;
 if not found then raise exception 'Firma non salvata'; end if;
 update public.tickets set status=case when p_completo then 'risolto'::public.ticket_status else 'in_lavorazione'::public.ticket_status end,
 data_intervento_effettiva=case when p_completo then now() else data_intervento_effettiva end, updated_at=now()
 where id=p_ticket and company_id=p_azienda;
 if not found then raise exception 'Intervento non aggiornato'; end if;
 if p_completo and p_piano is not null then
   if not exists(select 1 from public.piani_manutenzione where id=p_piano and company_id=p_azienda and attivo and impianto_id=lavoro.impianto_id)
   then raise exception 'Piano non disponibile'; end if;
   perform public.manutenzione_registra_esecuzione(p_piano,lavoro.impianto_id,p_rapporto,(now() at time zone 'Europe/Rome')::date);
 end if;
 return p_rapporto;
end $$;
revoke all on function public.firma_visita(uuid,uuid,uuid,boolean,uuid,jsonb) from public,anon;
grant execute on function public.firma_visita(uuid,uuid,uuid,boolean,uuid,jsonb) to authenticated;
