-- Conferma della bolla (30/12/2026):
--  * articolo di magazzino a matricola: la conferma accetta «serial_numbers», una per pezzo,
--    e le registra; il reso dalla bolla le segna «Reso»;
--  * reso da magazzino: non si rende la giacenza prenotata (stessa garanzia di «Preleva»).
-- Si parte dal corpo che è in produzione e si sostituiscono tre punti: se uno non si trova
-- la migrazione si ferma senza cambiare niente. Rilanciata non fa nulla.
SET LOCAL lock_timeout = '3s';

DO $mig$
DECLARE
  v_oid oid := 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid;
  f record;
  def text;
  vecchio text[];
  nuovo text[];
  i int;
  trovate int := 0;
BEGIN
  vecchio := ARRAY[
    $v$v_mov uuid; v_unita text;$v$,
    $v$    if not found or ws.tracking_mode='serialized' then raise exception 'Articolo di magazzino non valido o con numeri di serie da registrare'; end if;$v$,
    $v$   if ws.quantity+segno*q<0 then raise exception 'Giacenza insufficiente per il reso'; end if;$v$,
    $v$   update warehouse_stock set quantity=quantity+segno*q,last_delivery_date=d.data_ricezione,updated_at=now() where id=v_stock;$v$
  ];
  nuovo := ARRAY[
    $n$v_mov uuid; v_unita text; v_matr text; /* CONSEGNA_MATRICOLE_V1 */$n$,
    $n$    if not found then raise exception 'Articolo di magazzino non valido'; end if;$n$,
    $n$   if ws.quantity+segno*q<0 then raise exception 'Giacenza insufficiente per il reso'; end if;
   if segno=-1 and ws.quantity-coalesce(ws.quantity_reserved,0)<q then
    raise exception 'Giacenza prenotata: di questo articolo puoi rendere al massimo %', trim_scale(greatest(0,ws.quantity-coalesce(ws.quantity_reserved,0))) using errcode='P0001';
   end if;
   if ws.tracking_mode='serialized' then
    if q<>trunc(q) then raise exception 'Per questo articolo servono unità intere.' using errcode='22023'; end if;
    if jsonb_typeof(x->'serial_numbers') is distinct from 'array' then raise exception 'Scrivi una matricola diversa per ogni pezzo.' using errcode='22023'; end if;
    if jsonb_array_length(x->'serial_numbers')<>q or (select count(distinct btrim(s.value)) from jsonb_array_elements_text(x->'serial_numbers') s(value) where btrim(s.value)<>'')<>q then raise exception 'Scrivi una matricola diversa per ogni pezzo.' using errcode='22023'; end if;
   elsif jsonb_typeof(x->'serial_numbers')='array' and x->'serial_numbers'<>'[]'::jsonb then
    raise exception 'Articolo senza matricole: rimuovi i seriali.' using errcode='22023';
   end if;$n$,
    $n$   update warehouse_stock set quantity=quantity+segno*q,last_delivery_date=d.data_ricezione,updated_at=now() where id=v_stock;
   if ws.tracking_mode='serialized' then
    for v_matr in select btrim(s.value) from jsonb_array_elements_text(x->'serial_numbers') s(value) loop
     if segno=1 then
      if exists(select 1 from stock_units u where u.company_id=d.company_id and u.serial_number=v_matr) then
       raise exception 'Matricola % già registrata.', v_matr using errcode='P0001';
      end if;
      insert into stock_units(company_id,stock_item_id,serial_number,status,warehouse_id,supplier_id,purchase_price,purchase_ddt_ricezione_id,purchase_date,created_by)
      values(d.company_id,v_stock,v_matr,'available',v_wh,d.supplier_id,r.prezzo_unitario,d.id,coalesce(d.data_ricezione,(now() at time zone 'Europe/Rome')::date),auth.uid());
     else
      update stock_units set status='returned' where company_id=d.company_id and stock_item_id=v_stock and serial_number=v_matr
       and status='available' and warehouse_id=v_wh and purchase_ddt_ricezione_id=precedente.ddt_id;
      if not found then raise exception 'La matricola % non è disponibile fra quelle di questa bolla.', v_matr using errcode='P0001'; end if;
     end if;
    end loop;
   end if;$n$
  ];

  FOR f IN
    SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'private'
       AND p.proname IN ('commercial_raw_rpc_' || v_oid, 'commercial_rls_rpc_' || v_oid)
  LOOP
    trovate := trovate + 1;
    def := pg_get_functiondef(f.oid);
    CONTINUE WHEN position('CONSEGNA_MATRICOLE_V1' in def) > 0;
    FOR i IN 1..array_length(vecchio, 1) LOOP
      IF position(vecchio[i] in def) = 0 THEN
        RAISE EXCEPTION 'Punto % non trovato in %', i, f.oid::regprocedure;
      END IF;
      def := replace(def, vecchio[i], nuovo[i]);
    END LOOP;
    EXECUTE def;
  END LOOP;
  IF trovate = 0 THEN
    RAISE EXCEPTION 'Copie private di ddt_conferma_consegna non trovate';
  END IF;
END $mig$;
