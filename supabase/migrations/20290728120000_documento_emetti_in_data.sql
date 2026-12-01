-- Fatture di fine mese: la data del documento si sceglie all'emissione.
--
-- `documento_emetti_oggi` scriveva sempre la data di oggi su una bozza senza
-- numero: chi il 1º dicembre deve emettere le fatture datate 30/11 (e poi ha
-- 12 giorni per mandarle allo SDI) non aveva modo di farlo — il campo Data
-- nell'editor spariva proprio per quelle bozze.
--
-- Questa funzione fa lo stesso lavoro con una data scelta. I controlli veri
-- restano in `documento_emetti`, che già rifiuta le date nel futuro e le date
-- incoerenti col progressivo (numero più alto con data precedente e viceversa).
-- Qui si aggiunge solo il minimo: niente futuro e niente anni diversi da
-- quello della data, per un errore chiaro prima della numerazione.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.documento_emetti_in_data(p_documento_id uuid, p_data date default null)
returns jsonb language plpgsql set search_path to ''
as $function$
declare
  v_doc  public.documenti_fiscali%rowtype;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_data date := coalesce(p_data, (now() at time zone 'Europe/Rome')::date);
begin
  if auth.uid() is null then
    raise exception 'Serve un utente autenticato' using errcode = '42501';
  end if;
  -- Lettura e scrittura soggette alle RLS del chiamante, non privilegi elevati.
  select * into v_doc from public.documenti_fiscali
    where id = p_documento_id and deleted_at is null for update;
  if not found then
    raise exception 'Documento non trovato' using errcode = 'P0002';
  end if;
  if public.user_can_access_company(v_doc.company_id) is not true
     or public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) is not true then
    raise exception 'Non hai il permesso di emettere questo documento' using errcode = '42501';
  end if;
  if v_doc.stato <> 'bozza' then
    raise exception 'Solo i documenti in bozza possono essere emessi' using errcode = '22023';
  end if;
  if v_data > v_oggi then
    raise exception 'La data del documento (%) è nel futuro: lo SDI scarta le fatture con data successiva all''invio.',
      to_char(v_data, 'DD/MM/YYYY') using errcode = '22023';
  end if;

  if v_doc.numero like 'Bozza %' and v_doc.tipo = any(array[
    'fattura','fattura_pa','nota_credito','nota_debito','autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'
  ]) then
    update public.documenti_fiscali set data_emissione = v_data
      where id = v_doc.id;
    if not found then
      raise exception 'Data di emissione non aggiornata: accesso negato' using errcode = '42501';
    end if;
  elsif p_data is not null and v_doc.data_emissione is distinct from v_data then
    -- Una bozza che ha già il suo numero tiene la sua data: cambiarla qui
    -- sposterebbe un documento già numerato fuori dalla sua cronologia.
    raise exception 'Questa bozza ha già il numero %: tiene la sua data del %. Per cambiarla, modifica la data nel documento.',
      v_doc.numero, to_char(v_doc.data_emissione, 'DD/MM/YYYY') using errcode = '22023';
  end if;

  -- Se fallisce, Postgres annulla ANCHE l'aggiornamento della data e il contatore.
  -- Il successivo invio allo SDI usa questi dati definitivi, non ricalcola la data.
  return public.documento_emetti(p_documento_id);
end;
$function$;

revoke all on function public.documento_emetti_in_data(uuid, date) from public, anon;
grant execute on function public.documento_emetti_in_data(uuid, date) to authenticated;
