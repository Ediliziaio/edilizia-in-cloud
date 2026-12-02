create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$
 select $1 is not null and $3='00000000-0000-4000-a000-000000000010'::uuid
 and coalesce(current_setting('test.permesso',true),'si') <> $2 $$;
create schema private;
create function public.utente_sola_lettura(uuid) returns boolean language sql stable as $$ select coalesce(current_setting('test.readonly',true),'no')='si' $$;
create function private.programmazione_incarichi_autorizza(p uuid,s boolean) returns void language plpgsql stable as $$ begin
 if auth.uid() is null or p<>'00000000-0000-4000-a000-000000000010'::uuid or coalesce(current_setting('test.external',true),'no')='si'
 or coalesce(current_setting('test.blocked',true),'no')='si' or coalesce(current_setting('test.company',true),'own')='other'
 or public.has_permission_for_company(auth.uid(),'can_edit_orders',p) is not true or public.utente_sola_lettura(p)
 then raise exception 'Accesso non consentito' using errcode='42501';end if;end $$;
create function public.can_see_order(uuid,uuid,uuid) returns boolean language sql stable as $$ select coalesce(current_setting('test.hidden_order',true),'')<>$1::text $$;
create function public.commessa_aperta(uuid,uuid,text,text) returns boolean language sql stable as $$ select coalesce($4,'')<>'completed' and $2 is distinct from '00000000-0000-4000-a000-000000000999'::uuid $$;
create table public.orders(id uuid primary key,company_id uuid,status text,deleted_at timestamptz,assigned_to uuid,destination_warehouse_id uuid,current_status_id uuid,fulfillment_status text);
create table public.order_work_phases(id uuid primary key,order_id uuid,name text);
create table public.tickets(id uuid primary key,company_id uuid,impianto_id uuid);
create table public.assistenza_lavorazioni(id uuid primary key,company_id uuid,ticket_id uuid,nome text);
create table public.manutenzione_lavorazioni(id uuid primary key,company_id uuid,impianto_id uuid,nome text);
create table public.hr_profili(id uuid primary key,company_id uuid,user_id uuid,attivo boolean,nome text,cognome text);
create table public.hr_richieste(company_id uuid,profilo_id uuid,stato text,tipo text,data_inizio date,data_fine date,ore_richieste numeric);
create table public.hr_assenze_eventi(company_id uuid,hr_profilo_id uuid,tipo text,data_inizio date,data_fine date);
create table public.hr_giornate(company_id uuid,profilo_id uuid,data date,stato text,ore_lavorate numeric);
create table public.test_riposi(profilo_id uuid,giorno date);
create function public.manodopera_giorno_di_riposo(p uuid,g date) returns boolean language sql stable as $$ select exists(select 1 from public.test_riposi where profilo_id=p and giorno=g) $$;
create table public.mezzi(id uuid primary key,company_id uuid,deleted_at timestamptz,nome text,targa text);
create table public.external_teams(id uuid primary key,company_id uuid);
create table public.programmazione_giornate(id uuid primary key default gen_random_uuid(),company_id uuid,giorno date,stato text default 'bozza',versione int default 0,pubblicata_at timestamptz,modificata_dopo boolean default false,completa boolean default true,updated_by uuid,updated_at timestamptz,unique(company_id,giorno));
create table public.programmazione_interventi(id uuid primary key,company_id uuid,giornata_id uuid references public.programmazione_giornate(id) on delete cascade,posizione int,tipo text,order_id uuid,fase_id uuid,fonte_id uuid,titolo text,codice text,indirizzo text,lat double precision,lng double precision,inizio time,fine time,momento text,servono smallint,capo_hr_profilo_id uuid,note text,richiede text[]);
create table public.programmazione_persone(intervento_id uuid references public.programmazione_interventi(id) on delete cascade,hr_profilo_id uuid,company_id uuid,posizione smallint);
create table public.programmazione_mezzi(intervento_id uuid references public.programmazione_interventi(id) on delete cascade,mezzo_id uuid,company_id uuid);
create table public.programmazione_esterni(intervento_id uuid references public.programmazione_interventi(id) on delete cascade,external_team_id uuid,company_id uuid);
create table public.programmazione_avvisi(giornata_id uuid,hr_profilo_id uuid,visto_at timestamptz);
create table public.user_action_log(company_id uuid,user_id uuid,azione text,tabella text,record_id text,etichetta text,campi_modificati text[]);

-- Dipendenze canoniche del nuovo batch, controllabili senza servizi remoti.
create function private.programmazione_scope_cantiere(c uuid,o uuid,u uuid default auth.uid(),a text default 'view')returns boolean language sql stable as $$select not(coalesce(nullif(current_setting('test.commercial_hidden',true),''),'[]')::jsonb ? o::text)and not(a='edit'and coalesce(current_setting('test.commercial_edit_denied',true),'false')='true')$$;
create function private.programmazione_sorgente_nativa(f text)returns regprocedure language sql stable as $$select f::regprocedure$$;

create function public.commercial_ancestor_access(c uuid,r jsonb,a text default 'view')returns boolean language sql stable as $$select not(coalesce(nullif(current_setting('test.commercial_hidden',true),''),'[]')::jsonb ? coalesce(r->>'order_id',''))$$;
