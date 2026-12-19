-- 19/12/2026 · Impresa Vulcano: «Sposta rendiconto» rifiutava ogni rendiconto con una riga del listino
-- del committente («Spostamento bloccato. Verifica stato, rapportini, tariffe e collegamenti…»), cioè
-- quasi tutti. La tariffa sta nell'accordo del COMMITTENTE (es. «LISTINO TECHBAU 2026»), che vale per
-- tutte le sue commesse: spostando su una commessa dello stesso committente resta valida.
-- Lo stesso per il prezzo «del cantiere»: è un importo già scritto nella riga, che resta com'è (si
-- corregge in bozza). Restano vietati solo i legami che appartengono alla commessa di partenza
-- (fasi, voci di computo, rapportini, magazzino, rendiconto di periodo), ciascuno col suo messaggio.
create or replace function public.sposta_rendiconto_bozza(p_id uuid,p_origine uuid,p_destinazione uuid,p_motivo text,p_riapri boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare d public.rendiconti_giornalieri%rowtype; n integer; precedente text := current_setting('eic.rendiconto_giornaliero',true);
  cliente uuid;
begin
 if auth.uid() is null or p_destinazione is null or p_origine is null or p_origine=p_destinazione or coalesce(length(trim(p_motivo)),0) not between 3 and 500 then
   raise exception 'Seleziona una nuova commessa e indica la motivazione'; end if;
 perform 1 from public.orders where id in (p_origine,p_destinazione) order by id for update;
 perform private.rendiconto_giornaliero_puo_scrivere(p_origine);
 perform private.rendiconto_giornaliero_puo_scrivere(p_destinazione);
 select * into strict d from public.rendiconti_giornalieri where id=p_id and order_id=p_origine for update;
 select b.customer_id into cliente from public.orders a join public.orders b on b.customer_id=a.customer_id and b.company_id=a.company_id
  where a.id=p_origine and b.id=p_destinazione and a.company_id=d.company_id and a.deleted_at is null and b.deleted_at is null;
 if cliente is null then raise exception 'Scegli una commessa dello stesso cliente'; end if;
 perform 1 from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=p_id for update;
 if exists(select 1 from public.warehouse_movements where rendiconto_id=p_id) then
   raise exception 'Spostamento bloccato: il rendiconto ha movimenti di magazzino collegati.'; end if;
 if d.accettato_il is not null or d.accettato_da_nome is not null then
   raise exception 'Spostamento bloccato: il committente ha già accettato questo rendiconto.'; end if;
 if d.rapportino_id is not null or exists(select 1 from public.rendiconto_giornaliero_rapportini where rendiconto_giornaliero_id=p_id) then
   raise exception 'Spostamento bloccato: il rendiconto nasce dai rapportini di questa commessa. Sposta prima i rapportini, poi rifai il rendiconto.'; end if;
 if exists(select 1 from public.appalto_rendiconto_righe r where r.rendiconto_giornaliero_id=p_id and r.sal_id is not null) then
   raise exception 'Spostamento bloccato: il rendiconto è già nel rendiconto del periodo. Toglilo da lì prima di spostarlo.'; end if;
 if p_riapri and d.stato='confermato' then
   perform public.rendiconto_giornaliero_riapri(p_id);
   select * into strict d from public.rendiconti_giornalieri where id=p_id and order_id=p_origine;
   p_motivo := '[Riapertura] ' || trim(p_motivo);
 elsif p_riapri then raise exception 'Il rendiconto è cambiato nel frattempo: riapri la finestra e riprova.';
 end if;
 if d.stato <> 'bozza' then raise exception 'Spostamento bloccato: il rendiconto deve essere in bozza.'; end if;
 if exists(select 1 from public.appalto_rendiconto_righe r where r.rendiconto_giornaliero_id=p_id and
   (r.company_id<>d.company_id or r.order_id<>p_origine or r.stato<>'bozza')) then
   raise exception 'Spostamento bloccato: alcune righe non sono in bozza.'; end if;
 if exists(select 1 from public.appalto_rendiconto_righe r where r.rendiconto_giornaliero_id=p_id and
   num_nonnulls(r.fase_id,r.voce_computo_id)>0) then
   raise exception 'Spostamento bloccato: alcune righe sono legate alle fasi o al computo di questa commessa. Togli il collegamento in bozza, poi sposta.'; end if;
 if exists(select 1 from public.appalto_rendiconto_righe r where r.rendiconto_giornaliero_id=p_id and
   num_nonnulls(r.rapportino_id,r.da_rapportino_id,r.prelievo_stock_id,r.consumo_id,r.voce_libera_id)>0) then
   raise exception 'Spostamento bloccato: alcune righe vengono da rapportini o dal magazzino di questa commessa.'; end if;
 if exists(select 1 from public.appalto_rendiconto_righe r
   join public.appalto_tariffe t on t.id=r.tariffa_id
   join public.appalto_contratti c on c.id=t.contratto_id
   where r.rendiconto_giornaliero_id=p_id and c.committente_id is distinct from cliente) then
   raise exception 'Spostamento bloccato: alcune righe usano un listino che non è del committente della nuova commessa.'; end if;
 select coalesce(max(numero),0)+1 into n from public.rendiconti_giornalieri where order_id=p_destinazione;
 update public.rendiconti_giornalieri set order_id=p_destinazione,numero=n,updated_at=now() where id=p_id;
 perform set_config('eic.rendiconto_giornaliero','1',true);
 update public.appalto_rendiconto_righe set order_id=p_destinazione,updated_at=now() where rendiconto_giornaliero_id=p_id;
 perform set_config('eic.rendiconto_giornaliero',coalesce(precedente,''),true);
 insert into private.storico_spostamenti_rendiconto(company_id,documento,origine,destinazione,numero_origine,numero_destinazione,motivo,autore)
 values(d.company_id,p_id,p_origine,p_destinazione,d.numero,n,trim(p_motivo),auth.uid());
 return n;
end $$;
revoke all on function public.sposta_rendiconto_bozza(uuid,uuid,uuid,text,boolean) from public,anon;
grant execute on function public.sposta_rendiconto_bozza(uuid,uuid,uuid,text,boolean) to authenticated;
