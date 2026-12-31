"""Esegue dopo prova.py. Solo container del replay, transazione annullata."""
import json,sys
from pathlib import Path
from prova import sql,seed,here
c='af310000-0000-4000-a000-000000000001'
uid='af310000-0000-4000-a000-000000000010'
s="begin;\n"+seed+f"""
update public.companies set contabilita_generale_attiva=true;
delete from public.bank_accounts where company_id='{c}';
"""
test=(here/'test.sql').read_text()
auth=test[test.index('set local session_replication_role=origin;'):test.index('do $$')]+test[test.index("set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000010'"):test.index('do $$declare')]
for i,m in enumerate(['2025-12','2026-01']):
    f=json.loads((here/'esempio.json').read_text())
    f.update(azienda=c,periodo=m)
    d=m+'-01'
    p=f['paghe'][0]
    pid=p['persona']
    f['regole'][0].update(dal=m,al=m,versione='C'+str(i))
    p.update(regola='C'+str(i))
    e=f['eventi'][0]
    e.update(id='LAB-'+m,data=m+'-26',riferimento='SALDO-'+m)
    p['quote'][0]['ref']=e['riferimento']
    for r in f['ricevute']:
        r.update(protocollo=r['protocollo']+m,data=['2026-01-04','2026-02-04'][i])
    t=f['tributi'][0]
    if i:
        for obj,key in [(p,'busta'),(p,'documento'),(t,'id')]:
            obj[key]='2'+obj[key][1:]
        t.update(credito=0,ref='F24-01',conto='LAB')
        f['eventi'].append(dict(id='F24-LAB',conto='LAB',riferimento='F24-01',data='2026-02-16',importo=35000,esito='addebitato'))
        f['debiti'][-1].update(competenza=35000,regolato=0,finale=35000)
    else:
        s+=f"""insert into public.employees(id,company_id,first_name,last_name,is_active,data_assunzione,ccnl_applicato,livello_inquadramento)
        values('{pid}','{c}','Test','Laboratorio',true,'2025-12-01','TEST','L1');
        """
        for a in f['conti']:
            s+=f"""insert into public.bank_accounts(id,company_id,connection_id,external_account_id,account_name,currency,is_manual,created_at)
            values('{a["id"]}','{c}',gen_random_uuid(),'{a["id"]}','Test','EUR',false,'2025-01-01');"""
        for o in f['cantieri']:
            s+=f"insert into public.orders(id,company_id,description) values('{o['ordine']}','{c}','Prova');"
    for j,o in enumerate(f['ore']):
        ore=json.dumps([dict(employee_id=pid,ore=o['dichiarate']/100)])
        s+=f"""insert into public.campo_rapportini(company_id,order_id,user_id,role_type,stato,data_lavoro,presenze_registrate)
        values('{c}','{o["ordine"]}','{uid}','employee','approvato','{m}-0{j+2}','{ore}');"""
    s+=f"""insert into public.hr_cedolini(id,company_id,employee_id,anno,mese,mensilita,stato,documento_id,netto,lordo,contributi_datore,contributi_dipendente,ritenute_irpef,ore_lavorate,ore_straordinario,ore_assenza_giustificate,ore_assenza_non_giustificate)
    values('{p["busta"]}','{c}','{pid}',{m[:4]},{m[5:]},'ordinaria','emesso','{p["documento"]}',1500,2000,450,150,350,152,0,8,0);
    insert into public.hr_paghe_movimenti(company_id,profilo_id,data,tipo,importo,riferimento,fonte,richiesta_id,created_by)
    values('{c}','{pid}','{m}-26','tfr_quota',110,'Laboratorio {m}','consulente',gen_random_uuid(),'{uid}');
    insert into public.f24_entries(id,company_id,anno,mese,tributo_code,tributo_descrizione,importo,stato,data_scadenza,data_pagamento)
    values('{t["id"]}','{c}',{m[:4]},{m[5:]},'1001','Laboratorio',350,'pagato','{d}'::date+interval '1 month 15 days','{d}'::date+interval '1 month 15 days');
    """
    f['debiti'][0].update(iniziale=i*11000,regolato=0,finale=(i+1)*11000)
    f['conti'][0]['estratto']=300000-150000*i
    scr='31111111-1111-4111-8111-00000000000'+str(i)
    s+=f"""insert into public.contabilita_scritture(id,company_id,esercizio,numero,data_registrazione,causale,origine)
    values('{scr}','{c}',{m[:4]},1,'{d}','Prova','apertura');"""
    # Rappresentazione sintetica dei saldi di fine periodo, con compensazioni a saldo nullo.
    saldi={x['mastri'][0]:x['estratto'] for x in f['conti']}
    saldi.update({x['conto']:-x['finale'] for x in f['debiti']})
    saldi['41111111-1111-4111-8111-000000000099']=-sum(saldi.values())
    for j,(k,v) in enumerate(saldi.items()):
        if not i:
            nat,voce=("attivo","'C.IV.1'") if j<2 else ("passivo","null")
            s+=f"""insert into public.contabilita_conti(id,company_id,codice,descrizione,natura,voce_cee)
            values('{k}','{c}','LAB{j}','Prova','{nat}',{voce});"""
        for n,val in enumerate([v] if v else [100,-100]):
            s+=f"""insert into public.contabilita_righe(scrittura_id,company_id,riga,conto_id,dare,avere)
            values('{scr}','{c}',{2*j+n+1},'{k}',{max(val,0)/100},{max(-val,0)/100});"""
    s+=auth
    if i:
        s+=f"""do $$begin
        begin
        perform public.eic_controllo_mese('{c}','{d}','{json.dumps(f).replace("LAB-2026-01","LAB-2025-12")}',0,'Doppia prova');
        raise exception 'Duplicato ammesso';
        exception when raise_exception then if sqlerrm not like 'Protocollo o movimento%' then raise;end if;end;
        begin
        perform public.eic_controllo_mese('{c}','{d}',jsonb_set('{json.dumps(f)}'::jsonb,'{{regole,0,versione}}','"C0"'),0,'Contratto modificato');
        raise exception 'Regola riscritta';
        exception when raise_exception then if sqlerrm not like 'Regola contrattuale modificata%' then raise;end if;end;
        end $$;"""
    s+=f"""select public.eic_controllo_mese('{c}','{d}','{json.dumps(f)}',0,'Prova di chiusura');
    select public.eic_controllo_mese('{c}','{d}','{json.dumps(f)}',1,'Riprova chiusura');
    reset role;set local session_replication_role=replica;"""
staff='af310000-0000-4000-a000-000000000011'
s+=f"update public.employees set portal_user_id='{staff}' where id='{pid}';"
for ruolo,n in [('amministrazione',1),('consulente',2),('dipendente',1),('capocantiere',1)]:
    ordine="'"+f['cantieri'][0]['ordine']+"'" if ruolo=='capocantiere' else 'null'
    s+=auth+f"""do $$begin perform public.eic_delega_mese('{c}','{d}','{staff}','{ruolo}',{ordine});end $$;reset role;"""
    s+=auth.replace(uid,staff)+f"""do $$begin
    if public.eic_sintesi_mese('{c}','{d}') is distinct from jsonb_build_object('profilo','{ruolo}','numero',{n}) then raise exception 'Proiezione {ruolo}';end if;
    begin perform public.eic_controllo_mese('{c}','{d}');raise exception 'Dettaglio visibile';exception when insufficient_privilege then null;end;
    begin perform public.eic_sintesi_mese('{c}','2025-12-01');raise exception 'Altro periodo visibile';exception when insufficient_privilege then null;end;
    end $$; reset role;"""
    s+=auth+f"""do $$begin perform public.eic_delega_mese('{c}','{d}','{staff}',null);end $$;reset role;"""
    s+=auth.replace(uid,staff)+f"""do $$begin
    begin perform public.eic_sintesi_mese('{c}','{d}');raise exception 'Revoca inefficace';exception when insufficient_privilege then null;end;
    end $$;reset role;"""
s+=auth+f"select public.eic_controllo_mese('{c}','2025-12-01');reset role;rollback;"
rows=list(map(json.loads,sql(s).splitlines()))
assert len(rows)==5 and rows[0]==rows[1]==rows[4] and rows[2]==rows[3]
assert sql("select count(*) from auth.users")=='0'
Path(sys.argv[2]).write_text(json.dumps(rows[::2][:2]))
print('OK due periodi, doppio invio, blocco riuso, dicembre invariato e rollback')
