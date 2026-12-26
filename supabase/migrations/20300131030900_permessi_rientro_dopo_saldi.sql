-- Dopo 20291213145300 e 20291213213000, senza modificare il calcolo dei saldi.
-- Prove su entrambe le versioni storiche. Il registro deve corrispondere al lettore corrente.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $chiusura$
DECLARE
 spec record; impl record; body_hash text; def text; patched text; acl aclitem[]; owner oid; mode boolean;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.materiale_rientro_magazzino(uuid,numeric,uuid,numeric)'::regprocedure,
   ARRAY['5b1c7daf6e524aa930d57e9911175808','9b27d7317461b29bc86259c3d69906a6','680fb993d57cadde072c88ac71734bf4','9b1ae350e3e80ac8e368844b35898384',
    -- Controlli costi del 26/01, ramo ufficiale e ramo con visibilità limitata.
    '28898b0cb33055ca19b1799302daedf5','76f5fca57b8f7ce4a880efbdc339a934'],
   E'\n  update public.warehouse_stock set quantity = coalesce(quantity, 0) + p_quantita, updated_at = now() where id = ws.id;',
   E'\n  if not coalesce(public.warehouse_can_write_v4(o.company_id, ws.warehouse_id), false) then\n    raise exception ''Non puoi far rientrare merce in questo magazzino.'' using errcode = ''42501'';\n  end if;')
 ) AS x(wrapper, hashes, anchor, guard) LOOP
  FOR impl IN SELECT funzione FROM private.authorization_rpc_implementazioni(spec.wrapper) LOOP
   SELECT md5(prosrc), proacl, proowner, prosecdef INTO body_hash, acl, owner, mode FROM pg_proc WHERE oid=impl.funzione;
   IF body_hash <> ALL(spec.hashes) THEN
    RAISE EXCEPTION 'Magazzino: corpo inatteso per % (%)', impl.funzione, body_hash USING ERRCODE='55000';
   END IF;
   IF NOT mode AND NOT EXISTS (
     SELECT FROM private.commessa_importi_lettori_verificati
     WHERE funzione='private.'||(SELECT proname FROM pg_proc WHERE oid=impl.funzione)
       AND body_md5=body_hash
   ) THEN RAISE EXCEPTION 'Lettore rientro non verificato' USING ERRCODE='55000'; END IF;
   def := pg_get_functiondef(impl.funzione);
   IF (length(def) - length(replace(def, spec.anchor, ''))) / length(spec.anchor) <> 1 THEN
    RAISE EXCEPTION 'Magazzino: punto di innesto non univoco in %', impl.funzione USING ERRCODE='55000';
   END IF;
   patched := replace(def, spec.anchor, spec.guard || spec.anchor);
   EXECUTE patched;
   IF (SELECT proacl FROM pg_proc WHERE oid=impl.funzione) IS DISTINCT FROM acl
      OR (SELECT proowner FROM pg_proc WHERE oid=impl.funzione) <> owner
      OR (SELECT prosecdef FROM pg_proc WHERE oid=impl.funzione) <> mode THEN
    RAISE EXCEPTION 'Magazzino: privilegi cambiati in %', impl.funzione USING ERRCODE='55000';
   END IF;
   -- Un clone invoker già verificato come lettore degli importi della commessa
   -- (commessa_importi_lettori_verificati, impronta esatta) resta verificato:
   -- l'innesto aggiunge solo il controllo di scrittura sul magazzino e non
   -- cambia cosa legge da orders. Senza questo, commessa_importi_guardia
   -- rifiuterebbe (42501) ogni configurazione dell'accesso commerciale.
   UPDATE private.commessa_importi_lettori_verificati v
      SET body_md5=(SELECT md5(prosrc) FROM pg_proc WHERE oid=impl.funzione),verificato_il=current_date
    WHERE v.funzione='private.'||(SELECT proname FROM pg_proc WHERE oid=impl.funzione)
      AND v.body_md5=body_hash;
  END LOOP;
  IF NOT FOUND THEN RAISE EXCEPTION 'Magazzino: nessuna implementazione per %', spec.wrapper USING ERRCODE='55000'; END IF;
 END LOOP;
END $chiusura$;
DO $lettori$
BEGIN
 IF to_regclass('private.commessa_importi_lettori_scoperti') IS NOT NULL
    AND EXISTS(SELECT 1 FROM private.commessa_importi_lettori_scoperti) THEN
  RAISE EXCEPTION 'Magazzino: lettori degli importi scoperti dopo gli innesti' USING ERRCODE='55000';
 END IF;
END $lettori$;
COMMIT;
