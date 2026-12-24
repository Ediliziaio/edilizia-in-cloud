-- Prove sul laboratorio isolato, con dati sintetici e tutto annullato alla fine.
--   A10  la stessa fattura legata al costo e divisa a quote conta una volta sola
--   A15  una TD08 toglie dall'ordine quanto una TD04
--   A20  anon non ha nessun privilegio sulla vista del margine
-- Uso: psql -XqAt -v ON_ERROR_STOP=1 -d <database del laboratorio> < scripts/ce-subappalti/fattura-due-strade.sql
begin;
do $prova$
declare
  az constant uuid := 'd2000000-0000-4000-a000-000000000002';
  commessa constant uuid := 'd2550000-0000-4000-a000-000000000048';
  utente uuid;
  ordine uuid; altro uuid; costo_nota uuid; fattura uuid; costo uuid; nota uuid;
  base numeric; dopo numeric; vista numeric; aggregato numeric; tipo text;
  effetto numeric[] := '{}';
  rifiutata boolean;
begin
  select id into strict utente from auth.users where email='ce22-admin@example.invalid';
  -- Un ordine superato dalla sua fattura: lì una quota in più si vede tutta.
  select po.id, c.id into strict ordine, costo_nota
    from public.purchase_orders po
    join public.company_costs c on c.purchase_order_id=po.id and c.annullato_il is null
   where po.order_id=commessa and po.company_id=az and c.amount>po.subtotal and po.subtotal>1000
   order by po.id limit 1;
  select id into strict altro from public.purchase_orders
   where order_id=commessa and company_id=az and id<>ordine
     and status in ('inviato','confermato','parziale','ricevuto') order by id limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub',utente,'role','authenticated')::text, true);
  set local role authenticated;

  -- La strada normale: divisa fra due ordini, poi contabilizzata.
  insert into public.fatture_ricevute(company_id,numero_fattura,data_fattura,tipo_documento,cedente_ragione_sociale,
      imponibile_totale,iva_totale,totale_documento,stato,aggancio_oda_manuale)
    values(az,'CE22-DUE-STRADE','2026-12-01','TD01','Fornitore sintetico',300,66,366,'letta',true) returning id into fattura;
  perform public.collega_fattura_a_ordini(fattura, jsonb_build_array(
    jsonb_build_object('purchase_order_id',ordine,'importo',200),
    jsonb_build_object('purchase_order_id',altro,'importo',100)));
  perform public.contabilizza_fattura_ricevuta(fattura);
  select company_cost_id into strict costo from public.fatture_ricevute where id=fattura;
  reset role; -- il costo degli ordini è un conto interno: chi è collegato non lo chiama da sé
  select sum(importo) into base from public.marginalita_costo_oda(commessa);

  -- Stessa nota, due tipi: stesso effetto. Prima del doppio legame, che coprirebbe la differenza.
  foreach tipo in array array['TD04','TD08'] loop
    begin
      set local role authenticated;
      insert into public.fatture_ricevute(company_id,numero_fattura,data_fattura,tipo_documento,cedente_ragione_sociale,
          imponibile_totale,iva_totale,totale_documento,stato,aggancio_oda_manuale,purchase_order_id)
        values(az,'CE22-NOTA','2026-12-02',tipo,'Fornitore sintetico',500,110,610,'letta',true,
          (select purchase_order_id from public.company_costs where id=costo_nota)) returning id into nota;
      perform public.contabilizza_fattura_ricevuta(nota);
      reset role;
      select sum(importo) into dopo from public.marginalita_costo_oda(commessa);
      select sum(importo) into aggregato from public.marginalita_costo_oda() where order_id=commessa;
      if aggregato is distinct from dopo then raise exception 'A15 % aggregato: % invece di %', tipo, aggregato, dopo; end if;
      raise exception using errcode='ZZ001', message=dopo::text;
    exception when sqlstate 'ZZ001' then effetto := effetto || sqlerrm::numeric; end;
  end loop;
  if effetto[1]<>base-500 then raise exception 'A15: la TD04 toglie % invece di 500', base-effetto[1]; end if;
  if effetto[1]<>effetto[2] then raise exception 'A15: TD04 %, TD08 %', effetto[1], effetto[2]; end if;
  raise notice 'A15 ok: TD04 e TD08 portano entrambe a %', effetto[1];
  set local role authenticated;

  -- Le funzioni pubbliche non creano il secondo legame.
  rifiutata := false;
  begin
    perform public.collega_fattura_a_ordini(fattura, jsonb_build_array(jsonb_build_object('purchase_order_id',ordine,'importo',300)));
  exception when raise_exception then rifiutata := true; end;
  if not rifiutata then raise exception 'A10: la funzione ha accettato il secondo legame'; end if;
  rifiutata := false;
  begin
    insert into public.fattura_ricevuta_ordini(company_id,fattura_id,purchase_order_id,importo) values(az,fattura,ordine,1);
  exception when insufficient_privilege then rifiutata := true; end;
  if not rifiutata then raise exception 'A10: quota inserita a mano'; end if;

  -- La scrittura diretta della fattura invece lo crea: il trigger porta il costo sull'ordine.
  update public.fatture_ricevute set purchase_order_id=ordine where id=fattura;
  if (select purchase_order_id from public.company_costs where id=costo) is distinct from ordine
     or (select count(*) from public.fattura_ricevuta_ordini where fattura_id=fattura)<>2 then
    raise exception 'A10: il doppio legame non si è creato, la prova non prova più niente';
  end if;
  select costo_acquisti into vista from public.v_ordine_marginalita where id=commessa;
  reset role;
  select sum(importo) into dopo from public.marginalita_costo_oda(commessa);
  select sum(importo) into aggregato from public.marginalita_costo_oda() where order_id=commessa;
  if dopo is distinct from base then raise exception 'A10: stessa fattura contata due volte, % invece di %', dopo, base; end if;
  if aggregato is distinct from base then raise exception 'A10 aggregato: % invece di %', aggregato, base; end if;
  raise notice 'A10 ok: % prima e dopo il secondo legame (vista: %)', base, vista;

  if exists(select 1 from unnest(array['select','insert','update','delete','truncate','references','trigger']) p
             where has_table_privilege('anon','public.v_ordine_marginalita',p))
     or has_any_column_privilege('anon','public.v_ordine_marginalita','select,insert,update,references') then
    raise exception 'A20: anon ha ancora privilegi sulla vista del margine';
  end if;
  if not has_table_privilege('authenticated','public.v_ordine_marginalita','select') then raise exception 'A20: lettura tolta a chi serve'; end if;
  raise notice 'A20 ok: anon senza privilegi';
end
$prova$;
rollback;
