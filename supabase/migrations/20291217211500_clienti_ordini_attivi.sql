-- I nomi delle funzioni interne dipendono dagli OID nella singola installazione.
-- Aggiorna solo le due implementazioni effettivamente chiamate dalle RPC del CRM.
do $fix$
declare
  r record;
  impl regprocedure;
  ddl text;
  src text;
begin
  for r in select * from (values
    ('get_customers_paginated', E'FROM public.orders\n      WHERE company_id = p_company_id\n      GROUP BY customer_id',
     E'FROM public.orders\n      WHERE company_id = p_company_id AND deleted_at IS NULL\n      GROUP BY customer_id'),
    ('get_customer_stats', 'INNER JOIN public.orders o ON o.customer_id = p.id AND o.company_id = p_company_id',
     'INNER JOIN public.orders o ON o.customer_id = p.id AND o.company_id = p_company_id AND o.deleted_at IS NULL')
  ) as patches(nome,vecchio,nuovo)
  loop
    select p.oid::regprocedure,p.prosrc into strict impl,src
      from pg_proc w join pg_proc p on p.proargtypes=w.proargtypes
      and p.proname=substring(w.prosrc from 'private\.(commercial_raw_rpc_[0-9]+)\(')
      where w.pronamespace='public'::regnamespace and w.proname=r.nome
      and p.pronamespace='private'::regnamespace;
    if strpos(src,r.nuovo)>0 then continue; end if;
    if cardinality(string_to_array(src,r.vecchio))<>2 then
      raise exception 'Definizione inattesa per %',r.nome;
    end if;
    ddl:=pg_get_functiondef(impl);
    execute replace(ddl,r.vecchio,r.nuovo);
  end loop;
end
$fix$;
