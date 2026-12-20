-- Il consuntivo operativo di economia_commesse esclude gli oneri delle fonti.
-- La rettifica deve confrontare lo stesso perimetro, lasciando intatte
-- le righe debito nel risultato e gli eventuali veri resi di materiali.
do $fix$
declare
  definizione text := pg_get_functiondef('public.generale_piano_righe_reali(uuid,boolean,boolean)'::regprocedure);
  prima constant text := 'from costi c group by c.order_id';
  dopo constant text := 'from costi c where c.fonte is distinct from ''debito'' group by c.order_id';
begin
  if strpos(definizione,dopo)>0 then return; end if;
  if array_length(string_to_array(definizione,prima),1) is distinct from 2
     or strpos(definizione,'generale_fonti_movimenti')=0
     or strpos(definizione,'m.consuntivo - coalesce(t.tot, 0)')=0 then
    raise exception 'Definizione inattesa di generale_piano_righe_reali';
  end if;
  execute replace(definizione,prima,dopo);
end $fix$;

-- Stessa regola del confronto a video. Solo la singola voce collegata a
-- un'unità rogitata, con ricavo registrato, esaurisce la previsione automatica.
do $fix$
declare
  def text := pg_get_functiondef('public.generale_piano_numeri(uuid,boolean,boolean)'::regprocedure);
  prima constant text := 'when v_chiusa then 0 else coalesce(w.a_finire,';
  dopo constant text := $s$when v_chiusa or (w.rogitata and rv.reale > 0 and w.a_finire is null) then 0 else coalesce(w.a_finire,$s$;
  campi constant text := 'w.durata_mesi, w.a_finire';
begin
  if strpos(def,dopo)>0 then return; end if;
  if strpos(def,prima)=0 or strpos(def,campi)=0 then
    raise exception 'Definizione inattesa di generale_piano_numeri';
  end if;
  def := replace(def,campi,campi || $s$,
      (w.tipo='ricavo' and w.categoria='vendite' and w.figlia_id is not null
       and exists (select 1 from public.unita_immobiliari u
         where u.order_id=w.figlia_id and u.company_id=w.company_id
           and u.divisa_il is null and u.stato_vendita='rogitata')
       and count(*) filter (where w.tipo='ricavo' and w.categoria='vendite')
         over (partition by w.figlia_id)=1) as rogitata$s$);
  execute replace(def,prima,dopo);
end $fix$;
