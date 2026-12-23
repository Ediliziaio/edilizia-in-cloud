-- Un F24 del consulente caricato per errore (mese sbagliato, azienda sbagliata, documento doppio) si può togliere.
-- Finora si poteva solo sostituire con un altro F24.
--
-- La scadenza si annulla, il versamento esce e i contributi del datore di quel mese si rifanno con gli F24 rimasti.
-- Il PDF resta in archivio, con scritto chi l'ha tolto e quando, e si può caricare di nuovo.
-- Se l'F24 risulta pagato, o se la prima nota del mese è registrata con quell'F24, ci si ferma e si dice il passo da
-- fare prima: il pagamento e le scritture da qui non si toccano mai.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Un modo solo di annullare la scadenza di un F24: lo usano chi lo corregge e chi lo toglie.
create or replace function private.paghe_f24_annulla_scadenze(p_company uuid, p_versamenti uuid[], p_nota text)
returns integer
language sql security definer set search_path to ''
as $function$
  with annullate as (
    update public.scadenze s
       set status = 'annullata', notes = concat_ws(' ', nullif(s.notes, ''), p_nota)
      from public.f24_versamenti v
     where v.id = any (p_versamenti) and v.company_id = p_company
       and s.id = v.scadenza_id and s.company_id = p_company and s.status = 'da_pagare'
    returning s.id)
  select count(*)::integer from annullate
$function$;

revoke all on function private.paghe_f24_annulla_scadenze(uuid, uuid[], text) from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('public.paghe_registra_f24_corpo(uuid,text,jsonb)'::regprocedure);
  v_quante int;
  c_prima constant text := $a$  update public.scadenze s set status = 'annullata',
         notes = concat_ws(' ', nullif(s.notes, ''), 'Annullata: al suo posto c''è l''F24 caricato il ' || to_char(now() at time zone 'Europe/Rome', 'DD/MM/YYYY') || '.')
    from public.f24_versamenti v
   where v.id = any(v_prima) and s.id = v.scadenza_id and s.company_id = p_company and s.status = 'da_pagare';
$a$;
  c_dopo constant text := $b$  perform private.paghe_f24_annulla_scadenze(p_company, v_prima,
    'Annullata: al suo posto c''è l''F24 caricato il ' || to_char(now() at time zone 'Europe/Rome', 'DD/MM/YYYY') || '.');
$b$;
begin
  if strpos(v_def, c_dopo) > 0 then return; end if;
  v_quante := (length(v_def) - length(replace(v_def, c_prima, ''))) / length(c_prima);
  if v_quante <> 1 then raise exception 'Registrazione F24: l''annullo della scadenza c''è % volte invece di una', v_quante; end if;
  execute replace(v_def, c_prima, c_dopo);
end $patch$;

-- Senza conferma risponde che cosa succederebbe e che cosa manca, senza toccare niente: è quello che legge la finestra.
create or replace function public.paghe_togli_f24(p_company uuid, p_versamento uuid, p_conferma boolean default false)
returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare
  v public.f24_versamenti;
  s public.scadenze;
  v_scrittura public.contabilita_scritture;
  v_pagato boolean;
  v_del_mese boolean;
  v_chi text;
  v_annullate integer;
begin
  -- Gli stessi che lo possono caricare.
  if (public.e_amministratore_di(p_company) or public.has_role(auth.uid(), 'super_admin'::public.app_role)) is not true then
    raise exception 'Solo il titolare può togliere un F24' using errcode = 'P0001';
  end if;

  -- Fermi l'F24 e la sua scadenza: chi sta pagando o registrando il mese finisce prima, o trova l'F24 già tolto.
  select * into v from public.f24_versamenti where id = p_versamento and company_id = p_company for update;
  if v.id is null then
    raise exception 'Questo F24 non c''è più: ricarica la pagina' using errcode = 'P0001';
  end if;
  select * into s from public.scadenze where id = v.scadenza_id and company_id = p_company for update;
  v_pagato := coalesce(s.status in ('pagata', 'parziale'), false);

  -- La prima nota delle paghe del mese, se è in piedi ed è stata registrata con questo F24.
  select c.* into v_scrittura
    from public.contabilita_scritture c
   where c.company_id = p_company and c.origine = 'cedolini'
     and c.origine_id = md5('cedolini:' || p_company || ':' || v.anno || ':' || v.mese)::uuid
     and not exists (select from public.contabilita_scritture t where t.storno_di = c.id)
     and (exists (select from public.paghe_prospetti p
                   where p.company_id = p_company and p.origine_id = c.origine_id and p.versamento_id = v.id)
          or exists (select from private.paghe_revisioni r
                      where r.azienda = p_company and r.scrittura = c.id
                        and (r.dati->>'f24' = v.id::text
                             -- La registrazione nomina l'F24 di allora: se uno corretto ne ha preso il posto, vale per quello.
                             or (r.dati->>'f24' not in (select x.id::text from public.f24_versamenti x where x.company_id = p_company)
                                 and exists (select from public.f24_versamenti_righe q
                                              where q.versamento_id = v.id
                                                and private.paghe_tributo_del_personale(q.sezione, q.codice, q.causale))))))
   order by c.numero desc limit 1;

  if p_conferma is not true then
    return jsonb_build_object(
      'tolto', false, 'anno', v.anno, 'mese', v.mese, 'saldo', v.saldo,
      'scadenza', case when s.id is not null and s.status <> 'annullata' then
        jsonb_build_object('descrizione', s.description, 'importo', s.amount, 'scade', s.due_date, 'pagata', v_pagato) end,
      'prima_nota', case when v_scrittura.id is not null then
        jsonb_build_object('causale', v_scrittura.causale, 'data', v_scrittura.data_registrazione, 'esercizio', v_scrittura.esercizio) end,
      'aveva_sostituito', (select count(*) from public.hr_paghe_documenti d
                            where d.company_id = p_company and d.tipo = 'f24' and d.sostituito_da = v.documento_id));
  end if;

  if v_pagato then
    raise exception 'Questo F24 risulta pagato: togli prima il pagamento dallo Scadenzario' using errcode = 'P0001';
  end if;
  if v_scrittura.id is not null then
    raise exception 'La prima nota delle paghe di %/% è registrata con questo F24: storna prima quella scrittura dalla Contabilità',
      lpad(v.mese::text, 2, '0'), v.anno using errcode = 'P0001';
  end if;

  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email) into v_chi
    from public.profiles p where p.id = auth.uid();
  v_annullate := private.paghe_f24_annulla_scadenze(p_company, array[v.id],
    'Annullata: F24 tolto' || coalesce(' da ' || v_chi, '') || ' il ' || to_char(now() at time zone 'Europe/Rome', 'DD/MM/YYYY') || '.');

  -- I contributi INPS del mese che questo F24 portava nel costo delle buste.
  v_del_mese := exists (select from public.f24_versamenti_righe r
                         where r.versamento_id = v.id and r.sezione = 'inps' and r.causale = 'DM10'
                           and coalesce(r.mese, v.mese) = v.mese and coalesce(r.anno, v.anno) = v.anno);

  -- Un prospetto rimasto qui è di una registrazione già stornata: tenerlo impedirebbe di registrare di nuovo il mese.
  delete from public.paghe_prospetti where company_id = p_company and versamento_id = v.id;
  delete from public.f24_versamenti where id = v.id;

  if v_del_mese then
    if private.stipendio_contributi_datore_ripartisci(p_company, v.anno, v.mese) = 0 then
      -- Nessun altro F24 li porta: tornano sconosciuti, come prima di caricarlo.
      update public.hr_cedolini c set contributi_datore = null
       where c.company_id = p_company and c.anno = v.anno and c.mese = v.mese and c.generation_method = 'imported'
         and c.stato <> 'bozza' and c.contributi_dipendente is not null and c.lordo > 0 and c.contributi_datore is not null;
    end if;
  end if;

  -- Il PDF resta, con la lettura di allora e chi l'ha tolto.
  update public.hr_paghe_documenti d
     set dati = (coalesce(d.dati, '{}'::jsonb) - 'f24_versamento_id')
                || jsonb_build_object('f24_tolto', jsonb_build_object('da', auth.uid(), 'nome', v_chi, 'il', now()))
   where d.id = v.documento_id and d.company_id = p_company;
  -- Se aveva preso il posto di un altro F24, il PDF di quello torna a vedersi. Il versamento no: per averlo va ricaricato.
  update public.hr_paghe_documenti d
     set sostituito_da = null, dati = d.dati - 'f24_versamento_id'
   where d.company_id = p_company and d.tipo = 'f24' and d.sostituito_da = v.documento_id;

  insert into private.paghe_accessi (azienda, periodo, autore, azione)
  values (p_company, make_date(v.anno, v.mese, 1), auth.uid(), 'F24 tolto');

  return jsonb_build_object('tolto', true, 'anno', v.anno, 'mese', v.mese, 'saldo', v.saldo, 'scadenza_annullata', v_annullate > 0);
end $function$;

revoke all on function public.paghe_togli_f24(uuid, uuid, boolean) from public, anon;
grant execute on function public.paghe_togli_f24(uuid, uuid, boolean) to authenticated;
