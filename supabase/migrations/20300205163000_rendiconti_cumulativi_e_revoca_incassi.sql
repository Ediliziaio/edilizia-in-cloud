-- Una fattura può coprire più cantieri dello stesso committente.
set local lock_timeout = '3s';
set local statement_timeout = '60s';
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
        select committente_id, documento_fiscale_id
          from public.appalto_sal
         where company_id = v_company and documento_fiscale_id is not null
         group by committente_id, documento_fiscale_id
         -- Con più mesi, attribuire il documento al primo periodo coperto.
         having min(periodo_al) between v_dal and v_al
      ) s
      join public.documenti_fiscali d on d.id = s.documento_fiscale_id
     where d.company_id = v_company and d.deleted_at is null
       and d.tipo <> 'proforma' and d.stato <> 'stornata'$new$;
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

-- Nessun aggiornamento dello storico. Cambiano solo le prossime operazioni.
-- Manteniamo permessi, firme, wrapper e controlli di visibilità delle funzioni.
do $patch$
declare
  f record;
  d text;
  n integer := 0;
  originale text := $a$update public.appalto_sal set documento_fiscale_id = p_documento_id where id = p_sal_id;$a$;
  nuovo text := $b$if v_doc.tipo = 'proforma' or v_doc.stato in ('annullata','stornata') then
    raise exception 'Collega una fattura valida. Proforme e fatture annullate o stornate sono escluse.' using errcode = '23514';
  end if;
  -- Ricontrollo dopo un eventuale aggiornamento concorrente. Ordine dei lock
  -- uguale all'emissione (documento, poi rendiconto).
  perform 1 from public.documenti_fiscali
   where id = p_documento_id and deleted_at is null and stato = v_doc.stato
     and tipo = v_doc.tipo and company_id = v_sal.company_id
     and anagrafica_id is not distinct from v_doc.anagrafica_id
     and cliente_snapshot::jsonb is not distinct from v_doc.cliente_snapshot::jsonb for share;
  if not found then
    raise exception 'Documento modificato. Ricarica e riprova.' using errcode = '40001';
  end if;
  update public.appalto_sal set documento_fiscale_id = p_documento_id
   where id = p_sal_id and stato = v_sal.stato and company_id = v_sal.company_id
     and committente_id = v_sal.committente_id
     and (documento_fiscale_id is null or documento_fiscale_id = p_documento_id);
  if not found then
    raise exception 'Rendiconto modificato o già collegato a una fattura diversa. Ricarica e verifica.' using errcode = '40001';
  end if;$b$;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    where ((ns.nspname='public' and p.proname='appalto_sal_collega_fattura')
        or (ns.nspname='private' and p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'))
      and p.prosrc like '%into v_sal from public.appalto_sal where id = p_sal_id%'
      and p.prosrc like '%v_cliente_doc%'
  loop
    d := pg_get_functiondef(f.oid);
    if strpos(d, originale)>0 then
      d := replace(d, originale, nuovo);
      d := replace(d, 'when unique_violation then', 'when exclusion_violation then');
      d := replace(d, $a$Quella fattura e'' gia'' agganciata a un altro rendiconto: lo stesso incasso non si conta due volte$a$,
                      'La fattura è già collegata a un altro committente o a un’altra azienda');
      execute d;
    elsif strpos(d, nuovo)=0 then
      raise exception 'Corpo inatteso per %',f.oid::regprocedure;
    end if;
    n := n+1;
  end loop;
  if n=0 then raise exception 'Funzione di collegamento assente'; end if;

  -- Blocchiamo il rilascio se nel frattempo è cambiato un corpo atteso.
  for f in select * from (values
    ('public.appalto_sal_stato()',
     $a$d.id = old.documento_fiscale_id and d.stato = 'annullata'$a$,
     $a$d.id = old.documento_fiscale_id and d.stato in ('annullata','stornata')$a$),
    ('public.appalto_sal_fattura_emessa()',
     $a$set stato = 'approvato', documento_fiscale_id = null
     where documento_fiscale_id = new.id and stato = 'fatturato'$a$,
     $a$set stato = case when stato = 'fatturato' then 'approvato' else stato end,
           documento_fiscale_id = null
     where documento_fiscale_id = new.id$a$),
    ('public.fn_update_invoice_on_payment()',
     'payment_date = COALESCE(v_last_payment_date, payment_date)',
     'payment_date = CASE WHEN COALESCE(paid_amount,0) + v_differenza <= 0 THEN NULL
                             ELSE COALESCE(v_last_payment_date, payment_date) END'),
    ('private.bank_reverse_imported(uuid)',
     $a$paid_amount=greatest(0,coalesce(paid_amount,0)-a.amount),status='issued'$a$,
     $a$paid_amount=greatest(0,coalesce(paid_amount,0)-a.amount),
    payment_date=case when coalesce(paid_amount,0)<=a.amount then null
      else coalesce((select max(p.payment_date) from public.invoice_payments p
                      where p.invoice_id=a.invoice_id),payment_date) end,status='issued'$a$)
  ) as patches(firma,prima,dopo)
  loop
    d := pg_get_functiondef(f.firma::regprocedure);
    if strpos(d,f.prima)>0 then execute replace(d,f.prima,f.dopo);
    elsif strpos(d,f.dopo)=0 then raise exception 'Corpo inatteso per %', f.firma;
    end if;
  end loop;
end $patch$;
comment on function public.appalto_sal_collega_fattura(uuid,uuid) is
  'Una fattura può coprire più rendiconti della stessa azienda e dello stesso committente.';
