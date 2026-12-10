-- L'allarme degli allegati guarda solo da quando il tracciamento esiste (30/11/2026).
--
-- `metadata.allegati` lo scrive `sendEmailUnified` dal 30/11/2026, dopo la
-- ripubblicazione delle 61 funzioni che lo importano. Prima di quel momento il campo non
-- c'era per NESSUN invio: l'assenza non vuol dire «partito senza allegato», vuol dire
-- «non lo sapevamo». Senza questo paletto il primo controllo avrebbe gridato per le due
-- fatture spedite la mattina del 30/11 — quelle che hanno fatto scoprire il guasto e che
-- sono già state rimandate col PDF.
--
-- La data sta in `platform_settings` e non nel codice, così la si sposta senza
-- ripubblicare: `allegati_tracciati_dal`.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- La tabella ha solo chiave e valore: il perché sta qui sopra e nel codice.
insert into public.platform_settings (key, value)
values ('allegati_tracciati_dal', '2026-11-30T11:30:00Z')
on conflict (key) do nothing;

create or replace function public.ops_allegati_allarme_controlla(
  p_ore            integer default 24,
  p_ore_promemoria integer default 12,
  p_anteprima      boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dal    timestamptz := coalesce(
    (select nullif(value, '')::timestamptz from public.platform_settings where key = 'allegati_tracciati_dal'),
    '2026-11-30T11:30:00Z'::timestamptz
  );
  v_da     timestamptz := greatest(now() - make_interval(hours => greatest(1, coalesce(p_ore, 24))), v_dal);
  v_righe  jsonb;
  v_invii  integer;
  v_allarme public.ops_allegati_allarme;
begin
  select coalesce(jsonb_agg(r order by r->>'ultimo' desc), '[]'::jsonb), count(*)::int
    into v_righe, v_invii
  from (
    select jsonb_build_object(
             'template', l.template_type,
             'descrizione', coalesce(a.descrizione, l.template_type),
             'invii', count(*),
             'ultimo', max(l.sent_at),
             'esempio', min(l.subject)
           ) as r
      from public.email_delivery_log l
      join public.ops_email_allegato_atteso a on a.template_type = l.template_type
     where a.atteso
       and l.sent_at >= v_da
       and l.status in ('sent', 'delivered', 'opened', 'clicked')
       and not (l.metadata ? 'allegati')
     group by l.template_type, a.descrizione
  ) x;

  select * into v_allarme from public.ops_allegati_allarme where chiuso_il is null limit 1;

  if v_invii = 0 then
    if v_allarme.id is null then
      return jsonb_build_object('azione', 'niente', 'invii', 0, 'dal', v_da);
    end if;
    if p_anteprima then
      return jsonb_build_object('azione', 'risolto', 'invii', 0, 'allarme', v_allarme.id,
                                'aperto_il', v_allarme.aperto_il, 'dettagli', v_allarme.dettagli);
    end if;
    update public.ops_allegati_allarme set chiuso_il = now() where id = v_allarme.id;
    return jsonb_build_object('azione', 'risolto', 'invii', 0, 'allarme', v_allarme.id,
                              'aperto_il', v_allarme.aperto_il, 'dettagli', v_allarme.dettagli);
  end if;

  if v_allarme.id is not null then
    if not p_anteprima then
      update public.ops_allegati_allarme
         set invii = v_invii, dettagli = v_righe
       where id = v_allarme.id;
    end if;
    if v_allarme.ultima_notifica is not null
       and v_allarme.ultima_notifica > now() - make_interval(hours => greatest(1, coalesce(p_ore_promemoria, 12))) then
      return jsonb_build_object('azione', 'aspetta', 'invii', v_invii, 'allarme', v_allarme.id,
                                'dettagli', v_righe);
    end if;
    if p_anteprima then
      return jsonb_build_object('azione', 'avvisa', 'invii', v_invii, 'allarme', v_allarme.id,
                                'avviso_numero', v_allarme.notifiche_inviate + 1, 'dettagli', v_righe);
    end if;
    update public.ops_allegati_allarme
       set ultima_notifica = now(), notifiche_inviate = notifiche_inviate + 1
     where id = v_allarme.id;
    return jsonb_build_object('azione', 'avvisa', 'invii', v_invii, 'allarme', v_allarme.id,
                              'avviso_numero', v_allarme.notifiche_inviate + 1, 'dettagli', v_righe);
  end if;

  if p_anteprima then
    return jsonb_build_object('azione', 'avvisa', 'invii', v_invii, 'avviso_numero', 1, 'dettagli', v_righe);
  end if;
  insert into public.ops_allegati_allarme (invii, dettagli, ultima_notifica, notifiche_inviate)
       values (v_invii, v_righe, now(), 1)
    returning * into v_allarme;
  return jsonb_build_object('azione', 'avvisa', 'invii', v_invii, 'allarme', v_allarme.id,
                            'avviso_numero', 1, 'dettagli', v_righe);
end;
$$;

revoke all on function public.ops_allegati_allarme_controlla(integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.ops_allegati_allarme_controlla(integer, integer, boolean) to service_role;
