-- Le esecuzioni leggono sempre automation_nodes. La bozza resta separata
-- anche quando il flusso viene spento e non entra nello storico delle versioni.
alter table public.automation_flows add column if not exists draft_graph jsonb;

create or replace function public.guard_automation_publication()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.status <> 'published' or new.bulk_trigger_config is not null then return new; end if;
  if old.status = 'published' and old.version = new.version then return new; end if;
  if new.draft_graph is not null then
    raise exception 'Apri la bozza e conferma le modifiche prima di pubblicare.';
  end if;
  if old.status = 'published' and current_setting('eic.automation_publish', true) is distinct from new.id::text then
    -- Le impostazioni con approvazioni incrementano la versione senza
    -- riscrivere il grafo. Un salvataggio dei soli nodi non modifica questi campi.
    if new.version <> old.version + 1 or
       (to_jsonb(new) - array['version','updated_at','updated_by','draft_graph']) =
       (to_jsonb(old) - array['version','updated_at','updated_by','draft_graph']) then
      raise exception 'Automazione accesa. Ricarica e salva le modifiche in bozza.';
    end if;
    if exists (select 1 from public.automation_enrollments where flow_id=new.id and status in ('active','waiting','paused')) then
      raise exception 'Attendi la conclusione delle esecuzioni prima di modificare le regole di approvazione.';
    end if;
  end if;
  if not exists (select 1 from public.automation_nodes where flow_id=new.id and node_type in ('action','condition','delay','goal','split') and config_json->>'item_id' is distinct from 'note') then
    raise exception 'Aggiungi almeno un passo operativo.';
  end if;
  -- UNION deduplica anche i cammini circolari. Un ricevente non ha trigger.
  if exists (
    with recursive passi as (
      select id,node_type from public.automation_nodes where flow_id=new.id and company_id=new.company_id
        and node_type not in ('note','end') and config_json->>'item_id' is distinct from 'note'
    ), archi as (
      select c.from_node_id a,c.to_node_id b from public.automation_connections c
      join passi p on p.id=c.from_node_id join passi q on q.id=c.to_node_id where c.flow_id=new.id
    ), percorsi(a,b) as (
      select a,b from archi union select p.a,c.b from percorsi p join archi c on p.b=c.a
    )
    select 1 from passi n where
      exists (select 1 from percorsi where a=n.id and b=n.id)
      or (n.node_type='trigger' and not exists (select 1 from archi where a=n.id))
      or (n.node_type<>'trigger' and exists (select 1 from passi where node_type='trigger')
        and not exists (select 1 from percorsi p join passi t on t.id=p.a where t.node_type='trigger' and p.b=n.id))
  ) then raise exception 'Controlla i collegamenti. Ci sono passi isolati o circolari.'; end if;
  return new;
end $$;

drop trigger if exists guard_automation_publication on public.automation_flows;
create trigger guard_automation_publication before update of version,status on public.automation_flows
for each row execute function public.guard_automation_publication();

-- Il blocco sulle iscrizioni attive resta in save_automation_graph. Un errore
-- annulla anche la cancellazione della bozza e ogni scrittura nello storico.
create or replace function public.publish_automation_draft(p_flow_id uuid,p_company_id uuid,p_expected_updated_at timestamptz)
returns public.automation_flows language plpgsql security invoker set search_path = '' as $$
declare f public.automation_flows; g jsonb; previous text;
begin
  if auth.uid() is null then raise exception 'Autenticazione richiesta' using errcode='42501'; end if;
  select * into f from public.automation_flows where id=p_flow_id and company_id=p_company_id and deleted_at is null for update;
  if not found or f.updated_at is distinct from p_expected_updated_at or f.draft_graph is null then
    raise exception 'La bozza è cambiata. Ricarica e verifica le modifiche.' using errcode='PT409';
  end if;
  g := f.draft_graph;
  update public.automation_flows set draft_graph=null where id=f.id and company_id=p_company_id returning * into f;
  if not found then raise exception 'Permesso di modifica richiesto' using errcode='42501'; end if;
  previous := current_setting('eic.automation_publish',true);
  perform set_config('eic.automation_publish',f.id::text,true);
  perform public.save_automation_graph(f.id,f.company_id,f.updated_at,g->'nodes',g->'connections');
  perform set_config('eic.automation_publish',coalesce(previous,''),true);
  if f.status <> 'published' then
    update public.automation_flows set status='published',version=version+1 where id=p_flow_id and company_id=p_company_id;
    if not found then raise exception 'Pubblicazione non riuscita'; end if;
  end if;
  select * into strict f from public.automation_flows where id=p_flow_id and company_id=p_company_id;
  return f;
end $$;
revoke all on function public.publish_automation_draft(uuid,uuid,timestamptz) from public,anon;
grant execute on function public.publish_automation_draft(uuid,uuid,timestamptz) to authenticated;
