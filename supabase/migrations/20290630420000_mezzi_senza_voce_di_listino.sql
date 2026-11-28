-- I mezzi senza voce di listino, tutti insieme, con la proposta già pronta
-- ────────────────────────────────────────────────────────────────────────
-- 28/11/2026. Un mezzo senza `mezzi.tariffa_id` nei rendiconti nasce a prezzo zero: la riga esce
-- «prezzo da definire» e la conferma si blocca. Il legame si poteva fare solo dall'editor del
-- rendiconto, una riga alla volta, dentro il giorno che conteneva quel mezzo — e infatti i mezzi
-- scollegati erano 40 su 44 in Demo Azienda 2, 26 su 38 in Vulcano, 10 su 10 in Bonarrigo.
--
-- Questa funzione dà l'elenco in un colpo solo, con per ciascuno le voci del listino che somigliano
-- al suo nome (pg_trgm), così la schermata dei Mezzi li sistema tutti di fila. Propone e basta: a
-- collegare è `mezzo_collega_voce`, che chiede il permesso «Commesse → modifica».
--
-- Fuori dall'elenco: le attrezzature (non si noleggiano a ora nei rendiconti) e i mezzi cancellati.
-- Restano dentro quelli fuori servizio o in officina: i rendiconti dei giorni passati li citano
-- ancora.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function public.mezzi_senza_voce_proposte(p_company uuid, p_limite integer default 100)
returns table (
  mezzo_id uuid,
  nome text,
  targa text,
  tipo text,
  proposte jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if (select auth.uid()) is null
     or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.has_permission_for_company((select auth.uid()), 'can_edit_orders', p_company)
     or not public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', p_company) then
    return;
  end if;

  return query
    select m.id, m.nome, m.targa, m.tipo,
           coalesce((
             select jsonb_agg(x order by (x->>'somiglianza')::real desc)
               from (
                 select jsonb_build_object(
                          'listino_voce_id', t.id,
                          'descrizione', t.nome,
                          'unita', t.unita,
                          'prezzo', t.prezzo_vendita,
                          'somiglianza', public.similarity(private.nome_confrontabile(t.nome), private.nome_confrontabile(m.nome))
                        ) as x
                   from public.tariffe_aziendali t
                  where t.company_id = p_company
                    and coalesce(t.attivo, true)
                    and t.tipo in ('nolo', 'altro', 'trasporto')
                    and public.similarity(private.nome_confrontabile(t.nome), private.nome_confrontabile(m.nome)) > 0.12
                  order by public.similarity(private.nome_confrontabile(t.nome), private.nome_confrontabile(m.nome)) desc
                  limit 5
               ) s
           ), '[]'::jsonb)
      from public.mezzi m
     where m.company_id = p_company
       and m.deleted_at is null
       and m.tariffa_id is null
       and coalesce(m.classe, 'mezzo') = 'mezzo'
     order by m.nome
     limit greatest(1, least(coalesce(p_limite, 100), 300));
end;
$function$;

revoke all on function public.mezzi_senza_voce_proposte(uuid, integer) from public, anon;
grant execute on function public.mezzi_senza_voce_proposte(uuid, integer) to authenticated;

comment on function public.mezzi_senza_voce_proposte(uuid, integer) is
  'I mezzi dell''azienda senza voce di listino, con le voci che somigliano al loro nome: l''elenco da sistemare in blocco. Propone, non collega.';

-- Le voci di nolo dell'azienda, per chi nell'elenco vuole sceglierne una che non somiglia al nome.
create or replace function public.voci_nolo_azienda(p_company uuid, p_limite integer default 200)
returns table (listino_voce_id uuid, descrizione text, unita text, prezzo numeric, tipo text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if (select auth.uid()) is null
     or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', p_company) then
    return;
  end if;
  return query
    select t.id, t.nome, t.unita, t.prezzo_vendita, t.tipo
      from public.tariffe_aziendali t
     where t.company_id = p_company and coalesce(t.attivo, true)
       and t.tipo in ('nolo', 'altro', 'trasporto')
     order by t.nome
     limit greatest(1, least(coalesce(p_limite, 200), 500));
end;
$function$;

revoke all on function public.voci_nolo_azienda(uuid, integer) from public, anon;
grant execute on function public.voci_nolo_azienda(uuid, integer) to authenticated;

comment on function public.voci_nolo_azienda(uuid, integer) is
  'Le voci di listino di tipo nolo, altro o trasporto dell''azienda: la tendina completa quando la proposta per somiglianza non basta.';
