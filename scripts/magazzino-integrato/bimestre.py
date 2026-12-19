"""Profilo anonimo per giorno dal 1 ottobre. Tutti gli importi e gli articoli sono fittizi."""
import json
from datetime import date, timedelta
from pathlib import Path
import prova_concorrenza_clone as qa

def verifica():
    assert qa.must("select current_database()||'|'||current_setting('data_directory')") == 'eic_lotto_erp|/tmp/pg'
    p = json.loads(Path(__file__).with_name('profilo_bimestre.json').read_text())
    q, az = qa.lit, qa.AZ
    def giorno(i):
        return (date(2026,10,1)+timedelta(days=i)).isoformat()
    def ids(values):
        return ','.join(map(q,values))
    def attore(expr):
        return "set local role authenticated;select "+expr+";reset role;"
    assert len(p['abbinate']) == 83 and len(p['senzaFattura']) == 9
    assert sum(p['altreFatture']) == 195
    qa.must("create schema eic_test_sequenza;create table eic_test_sequenza.scenari(po_id uuid primary key,nome text)")
    cantieri = [qa.fixture('bimestre-'+str(i)) for i in range(6)]
    fatture, ddt, rapporti = [], [], []
    tot = metri = netto = consumati = 0
    for i,x in enumerate(cantieri):
        ordine, voce, po, poi, fornitore = map(q,[x['order'],x['item'],x['po'],x['poi'],x['supplier']])
        iva = str(i+1)*11
        bolle, fatt, giorni = [], [], {}
        for j,(g,consegne) in enumerate(p['abbinate']+[[None,[d]] for d in p['senzaFattura']]):
            if j%6 != i:
                continue
            refs, righe, legami = [], [], []
            for n,d in enumerate(consegne,1):
                doc,row,key = qa.uid(),qa.uid(),qa.uid()
                quantita = 8+(j+n)%7
                costo = 7+(j+n)%5
                giorni[d] = giorni.get(d,0)+quantita
                ddt.append(doc)
                bolle.append((d,doc,row,key,quantita))
                if g is not None:
                    netto += quantita*costo
                    legami.append((doc,d))
                    refs.append(f'<DatiDDT><NumeroDDT>QA-{doc}</NumeroDDT><DataDDT>{giorno(d)}</DataDDT><RiferimentoNumeroLinea>{n}</RiferimentoNumeroLinea></DatiDDT>')
                    righe.append(f'<DettaglioLinee><NumeroLinea>{n}</NumeroLinea><Descrizione>QA-CONCORRENZA</Descrizione><Quantita>{quantita}</Quantita><UnitaMisura>m</UnitaMisura><PrezzoUnitario>{costo}</PrezzoUnitario><PrezzoTotale>{quantita*costo}</PrezzoTotale><AliquotaIVA>22</AliquotaIVA></DettaglioLinee>')
            if g is not None:
                fatt.append((g,refs,righe,legami))
        for g,k in enumerate(p['altreFatture']):
            for j in range(k):
                if (g+j)%6 == i:
                    fatt.append((g,[],['<DettaglioLinee><NumeroLinea>1</NumeroLinea><Descrizione>Servizio QA</Descrizione><Quantita>1</Quantita><PrezzoUnitario>70</PrezzoUnitario><PrezzoTotale>70</PrezzoTotale><AliquotaIVA>22</AliquotaIVA></DettaglioLinee>'],[]))
        ordinati = sum(giorni.values())
        metri += ordinati
        claims=q(json.dumps(dict(sub=qa.ADMIN,role='authenticated')))
        headers=q(json.dumps({'x-azienda-scheda':az}))
        sql=[f"""begin; set local request.jwt.claim.sub='{qa.ADMIN}';set local request.jwt.claims={claims};set local request.headers={headers};
        update suppliers set vat_number='{iva}' where id={fornitore};
        update order_items set quantity={ordinati} where id={voce};
        update purchase_order_items set quantity={ordinati} where id={poi};"""]
        for d,doc,row,key,qty in sorted(bolle):
            args=[dict(riga_id=row,quantita=qty,residuo_atteso=qty,destinazione='cantiere',order_id=x['order'],order_item_id=x['item'])]
            sql.append(f"""insert into ddt_ricezione(id,company_id,purchase_order_id,order_id,numero_ddt,supplier_id,destinazione,data_ricezione)
            values('{doc}','{az}',{po},{ordine},'QA-{doc}',{fornitore},'cantiere','{giorno(d)}');
            insert into ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id)
            values('{row}','{az}','{doc}','QA-CONCORRENZA','m',{qty},{poi});""")
            sql.append(attore(f"public.ddt_conferma_consegna('{key}','{doc}',{q(args)})")*2)
        usati = 0
        for d,qty in sorted(giorni.items()):
            rid = qa.uid()
            rapporti.append(rid)
            usati += qty-2
            materiali=[dict(nome='QA-CONCORRENZA',quantita=qty-2,unita='m',order_item_id=x['item'],provenienza='cantiere')]
            sql.append(f"""insert into campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
              values('{rid}','{az}',{ordine},'employee','{giorno(d)}','approvato',{q(materiali)});""")
            sql.append(attore(f"public.rendiconto_giornaliero_del_giorno({ordine},'{giorno(d)}')")*2)
        consumati += usati
        for g,refs,righe,links in fatt:
            fid=qa.uid()
            fatture.append(fid)
            xml=f"""<FatturaElettronica><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Divisa>EUR</Divisa><Data>{giorno(g)}</Data><Numero>QA-{fid}</Numero></DatiGeneraliDocumento>{''.join(refs)}</DatiGenerali><DatiBeniServizi>{''.join(righe)}</DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>"""
            sql.append(f"""set local request.jwt.claims='{{"role":"service_role"}}';
            insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,fornitore_id,xml_raw)
            values('{fid}','{az}','Fornitore QA','{iva}','QA-{fid}','{giorno(g)}',{fornitore},{q(xml)});""")
            for doc,d in links:
                sql.append(f"insert into fattura_ddt(company_id,fattura_ricevuta_id,numero_ddt,data_ddt,ddt_ricezione_id,origine) values('{az}','{fid}','QA-{doc}','{giorno(d)}','{doc}','manuale');")
            sql.append(f"set local request.jwt.claims={claims};")
            for doc,d in links:
                sql.append(attore(f"public.ddt_prezzi_dal_collegamento('{fid}','{doc}')")*2)
        sql.append(attore(f"json_agg(s) from public.saldi_materiali_cantiere({ordine}) s"))
        sql.append('commit;')
        saldo=json.loads(qa.must('\n'.join(sql)).splitlines()[-1])
        assert saldo==[dict(riga=x['item'],consegnati=ordinati,usati=usati,rientrati=0,disponibili=ordinati-usati)],saldo
        assert qa.must(f"select quantity_received={ordinati} from purchase_order_items where id={poi}")=='t'
        assert qa.must(f"select count(*) from warehouse_movements where stock_item_id='{x['stock']}'")=='0'
        print('PASS cantiere',i+1,ordinati,usati,ordinati-usati)
    result=qa.must(f"""select
      (select count(*) from ddt_consegne where ddt_id in ({ids(ddt)})),
      (select count(*) from fatture_ricevute where id in ({ids(fatture)})),
      (select count(*) from fattura_ddt where fattura_ricevuta_id in ({ids(fatture)})),
      (select count(*) from ddt_valorizzazioni where ddt_id in ({ids(ddt)})),
      (select sum(prezzo_unitario*quantita)::int from ddt_valorizzazioni where ddt_id in ({ids(ddt)})),
      (select count(*) from appalto_rendiconto_righe where da_rapportino_id in ({ids(rapporti)}) and categoria='materiale'),
      (select sum(quantita)::int from appalto_rendiconto_righe where da_rapportino_id in ({ids(rapporti)}) and categoria='materiale')""")
    assert result==f'178|278|169|169|{netto}|{len(rapporti)}|{consumati}',result
    print('PASS BIMESTRE 6 ODA, 178 DDT, 278 XML, 169 valorizzazioni, euro',netto,'rapporti',len(rapporti),'metri',metri,consumati,metri-consumati)
