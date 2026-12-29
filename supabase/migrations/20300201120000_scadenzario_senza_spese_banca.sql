-- Scadenzario: fuori le spese della banca già addebitate (29/12/2026).
--
-- «Commissioni su bonifico 0,55 €» compariva come una scadenza. Sono costi nati dal movimento bancario (il segno
-- `[BANCA:<movimento>]` nelle note): la banca li ha già presi, non c'è mai stato niente da pagare. Restano nei costi,
-- in prima nota e nella riconciliazione. Tornano nello Scadenzario se il pagamento viene annullato o se arriva il fornitore.
--
-- Si toccano insieme le due letture (completa e per periodo) e l'impronta che le tiene legate: vedi 20300131215000.
-- Si può rilanciare.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.spesa_banca_gia_addebitata(p_note text, p_categoria text, p_nome text, p_pagato boolean, p_fornitore uuid)
returns boolean language sql immutable parallel safe set search_path to '' as $$
  select coalesce(p_pagato,false) and p_fornitore is null and coalesce(p_note,'') like '[BANCA:%'
    and (lower(coalesce(p_categoria,''))='spese bancarie' or coalesce(p_nome,'') ~* '^\s*comm(\.|issioni?\M)')
$$;
revoke all on function private.spesa_banca_gia_addebitata(text,text,text,boolean,uuid) from public, anon;
grant execute on function private.spesa_banca_gia_addebitata(text,text,text,boolean,uuid) to authenticated, service_role;

do $fuori$
declare
  v_def text; v_fonti text; v_impronta text;
  c_condizione constant text := 'not private.spesa_banca_gia_addebitata(%1$s.notes,%1$s.category,%1$s.name,%1$s.is_paid,%1$s.supplier_id)';
  c_nota constant text := 'confrontarla prima di togliere le spese della banca';
begin
  select prosrc into v_fonti from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
  if strpos(v_fonti,'spesa_banca_gia_addebitata')=0 then
    v_impronta:=md5(regexp_replace(regexp_replace(v_fonti,'--[^\n]*','','g'),'\s+','','g'));
    if v_impronta<>'00f537c98b3e202ac5c9506e3ffec9a3' then
      raise exception 'scadenzario_fonti è cambiata (%): %',v_impronta,c_nota; end if;
    v_def:=pg_get_functiondef('public.scadenzario_fonti(uuid)'::regprocedure);
    v_def:=replace(v_def,'c.annullato_il is null and c.amount>0 and c.id<>all($2)',
      'c.annullato_il is null and c.amount>0 and c.id<>all($2) and '||format(c_condizione,'c'));
    v_def:=replace(v_def,'private.scadenzario_costi_aperti(permission.company_id,$2) c where $3',
      'private.scadenzario_costi_aperti(permission.company_id,$2) c where $3 and '||format(c_condizione,'c'));
    if (length(v_def)-length(replace(v_def,'spesa_banca_gia_addebitata','')))/length('spesa_banca_gia_addebitata')<>2 then
      raise exception 'scadenzario_fonti: i due punti che leggono i costi non si trovano'; end if;
    execute v_def;
  end if;

  v_def:=pg_get_functiondef('private.scadenzario_intervallo(uuid,date,date)'::regprocedure);
  if strpos(v_def,'spesa_banca_gia_addebitata')=0 then
    v_def:=replace(v_def,'where not exists(select 1 from public.scadenze s
        where s.company_id=$1 and s.cost_id=c.id and s.cost_id=any($2))',
      'where '||format(c_condizione,'c')||' and not exists(select 1 from public.scadenze s
        where s.company_id=$1 and s.cost_id=c.id and s.cost_id=any($2))');
    if (length(v_def)-length(replace(v_def,'spesa_banca_gia_addebitata','')))/length('spesa_banca_gia_addebitata')<>1 then
      raise exception 'scadenzario_intervallo: il punto che legge i costi non si trova'; end if;
    execute v_def;
  end if;

  select md5(prosrc) into v_impronta from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
  v_def:=pg_get_functiondef('public.scadenzario_periodo(uuid,date,date)'::regprocedure);
  if v_def !~ $r$regprocedure\)='[0-9a-f]{32}'$r$ then raise exception 'scadenzario_periodo non ha più il confronto delle fonti'; end if;
  execute regexp_replace(v_def,$r$(regprocedure\)=')[0-9a-f]{32}'$r$,'\1'||v_impronta||$q$'$q$);
end $fuori$;
