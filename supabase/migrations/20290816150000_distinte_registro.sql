-- ============================================================================
-- Il registro delle distinte Ri.Ba. (07/12/2026)
--
-- Nasce da una domanda del titolare: «se un'azienda vuole vedere le Ri.Ba. che
-- sono state pagate, con i riferimenti, come fa?». Oggi lo Scadenzario dà le
-- RIGHE (linguetta «Pagate», filtro «Modalità: RiBa», colonna documento e
-- commessa, export), ma nessuna pagina dà le DISTINTE: nessuno può dire «il 30
-- settembre la banca ha ritirato 148.321,05 € e dentro c'erano queste 83».
--
-- Il registro non è «le Ri.Ba. pagate», ed è una scelta: le riconciliazioni
-- legate a un movimento Ri.Ba. in tutto il database sono 25, quindi un elenco
-- costruito sui legami sarebbe vuoto e sembrerebbe rotto. Qui la riga è
-- l'ADDEBITO DELLA BANCA — abbinato o no — perché la distinta esiste per il
-- fatto che la banca l'ha ritirata, non perché noi l'abbiamo registrata.
--
-- Lo scarto NON si ricalcola: viene da `riba_quadratura_distinte`, con la sua
-- finestra di ritiro (una Ri.Ba. appartiene alla distinta che la ritira entro
-- sette giorni dalla scadenza). Rifare il conto per scadenza darebbe numeri
-- diversi dalla pagina dello scadenzario e dal rapporto del mattino: sulla
-- distinta del 30/09 sono 481,67 € per ritiro e 11.498 € per scadenza.
--
-- Le distinte senza nessuna rata restano nell'elenco e si contano a parte
-- (`senza_rate`): su Impresa Vulcano sono il ritiro del 07/09 da 14.623,73 €,
-- il finanziamento da 1.593,87 € che torna ogni mese e quello del 01/12 da
-- 6.483,08 €. Sono le righe che nessuno sa spiegare, cioè le più utili.
-- ============================================================================

create or replace function public.distinte_registro(
  p_company_id uuid,
  p_dal date default null,
  p_al date default null,
  p_strumento text default null,
  p_stato text default null
) returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company_id) as puo
  ), tutte as (
    -- Una verità sola: l'elenco e lo scarto vengono dalla quadratura, con la sua
    -- finestra di ritiro. Rifare il conto qui darebbe numeri diversi dal brief.
    select q.* from public.riba_quadratura_distinte(p_company_id) q
     cross join permesso where permesso.puo and q.riga = 'distinta'
  ), classificate as (
    select t.*,
           case when not coalesce(t.riconciliata, false) then 'da_abbinare'
                when abs(coalesce(t.scarto, 0)) > 1 then 'con_scarto'
                else 'abbinata' end as stato,
           (coalesce(t.riba_nostre, 0) = 0) as senza_rate
      from tutte t
  ), filtrate as (
    select c.* from classificate c
     where (p_dal is null or c.data_distinta >= p_dal)
       and (p_al is null or c.data_distinta <= p_al)
       and (p_strumento is null or c.strumento = p_strumento)
       and (p_stato is null or c.stato = p_stato)
  )
  select jsonb_build_object(
    'permesso', (select puo from permesso),
    'totali', (select jsonb_build_object(
        'distinte', count(*),
        'addebitato', round(coalesce(sum(f.importo_banca), 0), 2),
        'nostro', round(coalesce(sum(f.importo_nostro), 0), 2),
        'scarto', round(coalesce(sum(f.importo_nostro), 0) - coalesce(sum(f.importo_banca), 0), 2),
        'da_abbinare', count(*) filter (where f.stato = 'da_abbinare'),
        'con_scarto', count(*) filter (where f.stato = 'con_scarto'),
        'senza_rate', count(*) filter (where f.senza_rate)) from filtrate f),
    'righe', (select coalesce(jsonb_agg(jsonb_build_object(
        'movimento_id', f.movimento_id,
        'data', f.data_distinta,
        'strumento', f.strumento,
        'importo_banca', f.importo_banca,
        'riba_nostre', f.riba_nostre,
        'importo_nostro', f.importo_nostro,
        'scarto', f.scarto,
        'scarto_pct', f.scarto_pct,
        'stato', f.stato,
        'senza_rate', f.senza_rate,
        'causale', f.causale) order by f.data_distinta desc, f.importo_banca desc), '[]'::jsonb)
      from filtrate f)
  );
$function$;

revoke all on function public.distinte_registro(uuid, date, date, text, text) from public, anon;
grant execute on function public.distinte_registro(uuid, date, date, text, text) to authenticated, service_role;

comment on function public.distinte_registro(uuid, date, date, text, text) is
  'Il registro delle distinte Ri.Ba. e RID: una riga per addebito della banca, abbinato o no, con lo scarto che calcola la quadratura (stessa finestra di ritiro) e i totali del periodo. Le distinte senza nessuna rata restano nell''elenco: sono quelle che nessuno sa spiegare.';
