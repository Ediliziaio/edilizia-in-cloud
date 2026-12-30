-- Una fattura può coprire più cantieri dello stesso committente.
set local lock_timeout = '3s';
create extension if not exists btree_gist with schema extensions;
set local search_path = pg_catalog, public, extensions;

-- Aggiorna anche i corpi privati generati per le aziende con visibilità
-- ristretta. Gli identificativi delle funzioni cambiano fra installazioni.
do $$
declare
  f record;
  definizione text;
  trovati integer := 0;
  prima text := $old$from public.appalto_sal s
      join public.documenti_fiscali d on d.id = s.documento_fiscale_id
     where s.company_id = v_company
       and s.periodo_al between v_dal and v_al
       and d.deleted_at is null$old$;
  dopo text := $new$from (
        -- Una riga per documento nel periodo, anche a parità di importo.
        select distinct committente_id, documento_fiscale_id
          from public.appalto_sal
         where company_id = v_company and periodo_al between v_dal and v_al
           and documento_fiscale_id is not null
      ) s
      join public.documenti_fiscali d on d.id = s.documento_fiscale_id
     where d.company_id = v_company and d.deleted_at is null$new$;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where ((n.nspname = 'public' and p.proname = 'appalto_conti_committente')
         or (n.nspname = 'private' and p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'))
       and p.prosrc like '%per_fatture as (%' and p.prosrc like '%public.appalto_sal%'
  loop
    definizione := pg_get_functiondef(f.oid);
    if strpos(definizione, prima) > 0 then
      execute replace(definizione, prima, dopo);
    elsif strpos(definizione, dopo) = 0 then
      raise exception 'Verificare il calcolo dei totali in %', f.oid::regprocedure;
    end if;
    trovati := trovati + 1;
  end loop;
  if trovati = 0 then raise exception 'Calcolo dei totali dei rendiconti non trovato'; end if;
end $$;

-- Protegge anche aggiornamenti diretti e collegamenti concorrenti.
do $$
begin
  if not exists (select from pg_constraint where conrelid = 'public.appalto_sal'::regclass
                 and conname = 'appalto_sal_fattura_stesso_committente') then
    alter table public.appalto_sal add constraint appalto_sal_fattura_stesso_committente
      exclude using gist (documento_fiscale_id with =, committente_id with <>)
      where (documento_fiscale_id is not null);
  end if;
  if not exists (select from pg_constraint where conrelid = 'public.appalto_sal'::regclass
                 and conname = 'appalto_sal_fattura_stessa_azienda') then
    alter table public.appalto_sal add constraint appalto_sal_fattura_stessa_azienda
      exclude using gist (documento_fiscale_id with =, company_id with <>)
      where (documento_fiscale_id is not null);
  end if;
end $$;
drop index if exists public.appalto_sal_un_documento;
