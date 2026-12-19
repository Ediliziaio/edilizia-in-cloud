"""Scenario 96, dal DDT diretto alla fattura XML e al consuntivo del cantiere."""
import json
import prova_concorrenza_clone as qa


def verifica(browser=False, anticipato=False, rettifica=False):
    if not __debug__:
        raise RuntimeError("Le asserzioni devono essere attive")
    qa.check_target()
    acquistati, usati, costo = (20, 20, 11) if rettifica else (100, 30, 10)
    totale = acquistati * costo
    x = qa.fixture('cantiere-rettifica' if rettifica else 'cantiere-anticipo' if anticipato else 'cantiere-fattura', True)
    piva = '22222222220' if rettifica else '00000000000' if not anticipato else '11111111115'
    q = qa.lit
    documento, fattura, rapporto = x['ddt'], qa.uid(), qa.uid()
    azienda, ordine, voce = qa.AZ, x['order'], x['item']
    data = qa.must("select current_date::text")
    qa.must(f"""begin;
        update suppliers set vat_number={q(piva)} where id={q(x['supplier'])};
        update order_items set quantity={acquistati} where id={q(voce)};
        update purchase_order_items set quantity={acquistati} where id={q(x['poi'])};
        update ddt_righe set quantita={acquistati} where id={q(x['row'])};
        update ddt_ricezione set destinazione='cantiere',warehouse_id=null where id={q(documento)};
        commit;""")
    righe = [dict(riga_id=x['row'], quantita=acquistati, residuo_atteso=acquistati,
                  destinazione='cantiere', order_id=ordine, order_item_id=voce)]
    conferma = f"public.ddt_conferma_consegna({q(qa.uid())},{q(documento)},{q(righe)})"

    def esegui(expr):
        result = qa.actor_call(expr)
        assert not result.returncode, result.stderr
        return result.stdout.strip()

    rend = f"public.rendiconto_giornaliero_del_giorno({q(ordine)},current_date)"

    def registra():
        materiali = [dict(nome='QA-CONCORRENZA',quantita=usati,unita='m',order_item_id=voce,provenienza='cantiere')]
        qa.must(f"""insert into campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
            values({q(rapporto)},{q(azienda)},{q(ordine)},'employee',current_date,'approvato',{q(materiali)})""")
        bozza = json.loads(esegui(rend))['id']
        return bozza

    if anticipato:
        bozza = registra()
        saldi = f"public.saldi_materiali_cantiere({q(ordine)})"
        prima = json.loads(esegui(f"(select json_agg(s) from {saldi} s)"))
        assert prima == [dict(riga=voce,consegnati=0,usati=usati,rientrati=0,disponibili=-usati)], prima
        assert qa.must(f"select count(*) from warehouse_movements where stock_item_id={q(x['stock'])}") == "0"
    esegui(conferma)
    proiezione = f"(select coalesce(json_agg(s),'[]'::json) from public.costi_fase_ddt_diretto({q(ordine)}) s)"
    assert json.loads(esegui(proiezione)) == []
    if rettifica:
        assert float(qa.must(f"select quantity*unit_price from purchase_order_items where id={q(x['poi'])}")) == 200
    xml = f"""<FatturaElettronica><FatturaElettronicaBody><DatiGenerali>
    <DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Divisa>EUR</Divisa></DatiGeneraliDocumento>
    <DatiDDT><NumeroDDT>QA-{documento}</NumeroDDT><DataDDT>{data}</DataDDT><RiferimentoNumeroLinea>1</RiferimentoNumeroLinea></DatiDDT>
    </DatiGenerali><DatiBeniServizi><DettaglioLinee><NumeroLinea>1</NumeroLinea><Descrizione>QA-CONCORRENZA</Descrizione>
    <Quantita>{acquistati}</Quantita><UnitaMisura>m</UnitaMisura><PrezzoUnitario>{costo}</PrezzoUnitario><PrezzoTotale>{totale}</PrezzoTotale>
    <AliquotaIVA>22</AliquotaIVA></DettaglioLinee></DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>"""
    qa.must(f"""begin;
        set local request.jwt.claims={q(json.dumps({'role':'service_role'}))};
        insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,fornitore_id,xml_raw)
        values({q(fattura)},{q(azienda)},'Fornitore QA',{q(piva)},{q('QA-'+fattura)},current_date,{q(x['supplier'])},{q(xml)});
        insert into fattura_ddt(company_id,fattura_ricevuta_id,numero_ddt,data_ddt,ddt_ricezione_id,origine)
        values({q(azienda)},{q(fattura)},{q('QA-'+documento)},current_date,{q(documento)},'manuale');
        commit;""")
    prezzo = f"public.ddt_prezzi_dal_collegamento({q(fattura)},{q(documento)})"
    primo = json.loads(esegui(prezzo))
    assert primo['stato'] in ('aggiornata','confermata'), primo
    if not anticipato:
        bozza = registra()
    esegui(conferma)
    assert json.loads(esegui(prezzo))['righe_prezzate'] == 0
    assert json.loads(esegui(rend))['id'] == bozza
    saldi = f"public.saldi_materiali_cantiere({q(ordine)})"
    saldo = json.loads(esegui(f"(select json_agg(s) from {saldi} s)"))
    assert saldo == [dict(riga=voce,consegnati=acquistati,usati=usati,rientrati=0,disponibili=acquistati-usati)], saldo
    stato = json.loads(qa.must(f"""select json_build_array(
       (select quantity from purchase_order_items where id={q(x['poi'])}),
       (select quantity_received from purchase_order_items where id={q(x['poi'])}),
       (select quantity from warehouse_stock where id={q(x['stock'])}),
       (select count(*) from warehouse_movements where stock_item_id={q(x['stock'])}),
       (select count(*) from order_items where order_id={q(ordine)}),
       (select count(*) from ddt_consegne where ddt_id={q(documento)}),
       (select count(*) from ddt_valorizzazioni where fattura_id={q(fattura)}),
       (select quantita from appalto_rendiconto_righe where da_rapportino_id={q(rapporto)} and categoria='materiale'))"""))
    assert stato == [acquistati,acquistati,0,0,1,1,1,usati], stato
    riepilogo = json.loads(esegui(f"(select json_agg(s) from public.oda_fatture_ricezioni_riepilogo({q(x['po'])}) s)"))
    assert len(riepilogo)==1 and riepilogo[0]['fattura_id']==fattura and float(riepilogo[0]['imponibile'])==totale and not riepilogo[0]['da_verificare'], riepilogo
    costi = json.loads(esegui(proiezione))
    assert costi == [dict(acquisto=x['poi'],quantita=acquistati,importo=totale)], costi
    if rettifica:
        valori = json.loads(qa.must(f'''select json_build_array(
          (select line_total from purchase_order_items where id={q(x['poi'])}),
          (select prezzo_unitario*quantita from ddt_valorizzazioni where fattura_id={q(fattura)}),
          (select importo from appalto_rendiconto_righe where da_rapportino_id={q(rapporto)} and categoria='materiale'))'''))
        assert valori == [200, 220, 0], valori
        for suffisso in ('3','4'):
            attore = '80000000-0000-4000-a000-00000000000' + suffisso
            claims = json.dumps(dict(sub=attore,role='authenticated'))
            intestazioni = json.dumps({'x-azienda-scheda':azienda})
            vuoto = qa.must(f"""begin;
                set local role authenticated;
                set local request.jwt.claim.sub={q(attore)};
                set local request.jwt.claims={q(claims)};
                set local request.headers={q(intestazioni)};
                select {proiezione}; rollback;""")
            assert json.loads(vuoto) == [], 'Costi visibili senza autorizzazione'
        parziale = qa.must(f"""begin;
            set local request.jwt.claim.sub={q(qa.ADMIN)};
            set local request.jwt.claims={q(json.dumps(dict(sub=qa.ADMIN,role='authenticated')))};
            set local request.headers={q(intestazioni)};
            update purchase_order_items set quantity=25 where id={q(x['poi'])};
            set local role authenticated;
            select {proiezione}; rollback;""")
        assert json.loads(parziale) == [], 'Riga parziale valorizzata come completa'
        assert json.loads(esegui(proiezione)) == costi
        print('PASS costi fase: lettore e dipendente esterno esclusi, ordine parziale escluso, ripristino senza duplicati')
        print('PREZZI ordine, valorizzazione DDT, importo della bozza', valori, 'costo di fase', costi[0]['importo'])
        return
    if anticipato:
        print("PASS consumo anticipato: saldo -30 prima della conferma DDT, poi 70 con la stessa bozza e senza ulteriori carichi")
    print("PASS cantiere XML: ordine 100, una consegna 100, una valorizzazione 1000, consumo e bozza 30, residuo 70, centrale invariato")

    if browser:
        import subprocess
        from pathlib import Path
        consegna = qa.must(f"select id from ddt_consegne where ddt_id={q(documento)}")
        fonte = dict(companyId=azienda, tipo='ddt', documento=documento, fonte=consegna)
        script = Path(__file__).with_name("prova_listino_browser.mjs")
        with subprocess.Popen(["node", str(script)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              text=True, cwd=script.parents[2]) as proc:
            try:
                print(json.dumps(fonte), file=proc.stdin, flush=True)
                impronta = None
                azioni = []
                for line in proc.stdout:
                    richiesta = json.loads(line)
                    assert richiesta["name"] == "listino_da_ricezione"
                    firma = richiesta["args"].get("p_impronta")
                    assert firma is None or firma == impronta
                    assert richiesta["args"] == dict(p_company=azienda, p_tipo='ddt', p_documento=documento,
                                                       p_fonte=consegna, p_riga=None, p_dopo=None, p_impronta=firma)
                    risposta = json.loads(esegui(f"public.listino_da_ricezione({q(azienda)},'ddt',{q(documento)},{q(consegna)},null,null,{q(firma)})"))
                    impronta = risposta.get("impronta")
                    azioni.append(risposta["azione"])
                    print(json.dumps(dict(data=risposta,error=None)), file=proc.stdin, flush=True)
                    if len(azioni) == 4:
                        proc.stdin.close()
                assert proc.wait(timeout=15)==0
                assert azioni == ["crea","salvato","presente","presente"], azioni
            finally:
                if proc.poll() is None:
                    proc.terminate()
        assert qa.must(f"select count(*) from article_families where supplier_id={q(x['supplier'])} and prezzo_base_acquisto=10")=='1'
        assert json.loads(esegui(f"(select json_agg(s) from {saldi} s)")) == saldo
        print("PASS listino browser: una scheda da 10, saldo invariato dopo i due replay")
