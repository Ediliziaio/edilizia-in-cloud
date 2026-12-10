-- La regola restrittiva sui rapportini chiedeva i diritti COMMESSA PER COMMESSA
-- (`private.office_order_rights(order_id)`), e quella funzione fa una query su `orders` a ogni
-- chiamata: circa 2 ms per riga. Su un'azienda con 4.272 rapportini sono ~21 secondi, oltre il tetto
-- di 20 s del client: la pagina Rapportini si arrendeva con «non riesco a leggere tutti i documenti».
--
-- Forma equivalente, scritta per essere valutata una volta sola dove possibile:
--   • la visibilità della commessa resta per riga, ma costa 0,13 ms (`office_visible_order`);
--   • i diritti sono quelli dell'AZIENDA, uguali per tutte le righe (`office_company_rights`,
--     0,02 ms): `office_order_rights` non faceva altro che leggerli dalla commessa;
--   • il cliente esterno non ha mai il diritto «personal», come prima.
-- `campo_rapportini.company_id` coincide sempre con l'azienda della commessa (verificato: 0 righe
-- diverse, 0 rapportini senza commessa).
--
-- Misurato prima di applicare, in transazioni annullate: un blocco da 1.000 righe passa da 5.266 a
-- 968 ms, la lettura intera da ~21 s a 984 ms. Le righe visibili sono IDENTICHE (impronta md5
-- dell'elenco completo) per titolare, impiegato d'ufficio, impiegato+dipendente e subappaltatore, in
-- due aziende diverse; un titolare di un'altra azienda continua a non vedere nulla.
do $$
begin
  set local lock_timeout = '10s';
  alter policy office_financial_select on public.campo_rapportini
    using (
      private.office_visible_order(order_id)
      and not coalesce(public.utente_e_cliente_esterno(), false)
      and coalesce((private.office_company_rights(company_id) ->> 'personal')::boolean, false)
    );
end
$$;
