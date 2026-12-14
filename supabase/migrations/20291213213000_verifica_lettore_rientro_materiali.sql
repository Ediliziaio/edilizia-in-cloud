-- 20291213145300 sostituisce solo il calcolo della quantità residua.
-- La copia invoker conserva orders_visibili e il controllo sui costi di 20290807110000.
-- Vincolare entrambe le versioni evita di accettare corpi locali non revisionati.
do $check$
declare
  entry oid := 'public.materiale_rientro_magazzino(uuid,numeric,uuid,numeric)'::regprocedure;
  suffix text;
  lettore text;
  precedente constant text := '9b27d7317461b29bc86259c3d69906a6';
  attuale constant text := '9b1ae350e3e80ac8e368844b35898384';
begin
  select substring(prosrc from 'commercial_(?:guard|rls|raw)_rpc_([0-9]+)') into suffix
    from pg_catalog.pg_proc where oid = entry;
  -- Gli ambienti con il solo nucleo pubblico non hanno copie invoker.
  if suffix is null then return; end if;
  lettore := 'private.commercial_rls_rpc_' || suffix;
  if not exists (
    select 1 from pg_catalog.pg_proc
    where oid = to_regprocedure(lettore || '(uuid,numeric,uuid,numeric)')
      and not prosecdef and md5(prosrc) = attuale
  ) then raise exception 'Versione non verificata del rientro materiali'; end if;

  update private.commessa_importi_lettori_verificati
     set body_md5 = attuale, verificato_il = current_date,
         motivo = '20291213145300 usa i saldi fisici per il rientro. Invariati visibilità commessa e controllo dei costi.'
   where funzione = lettore and body_md5 = precedente;
  if not exists (select 1 from private.commessa_importi_lettori_verificati
                 where funzione = lettore and body_md5 = attuale)
  then raise exception 'Lettore rientro non censito o modificato'; end if;
end $check$;
