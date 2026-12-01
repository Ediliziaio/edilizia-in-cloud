"""Concorrenza DDT: soltanto clone locale contrassegnato, dati QA sintetici."""
import uuid
import prova_concorrenza_clone as qa
qa.check_target(); f=qa.fixture('ddt-contemporanei'); number='QA-'+str(uuid.uuid4())[:8]
# La prima transazione mantiene il lucchetto fino al commit.
def run(n,date,hold=0):
 vals=','.join([qa.lit(qa.uid()),qa.lit(qa.AZ),qa.lit(f['supplier']),qa.lit(f['po']),qa.lit(n),qa.lit(date),"'magazzino'"])
 claims='{"sub":"'+qa.ADMIN+'","role":"authenticated"}';headers='{"x-azienda-scheda":"'+qa.AZ+'"}'
 return qa.execute('begin; set local statement_timeout=\'10s\'; set local role authenticated; set local request.jwt.claim.sub='+qa.lit(qa.ADMIN)+'; set local request.jwt.claims='+qa.lit(claims)+'; set local request.headers='+qa.lit(headers)+'; insert into public.ddt_ricezione (id,company_id,supplier_id,purchase_order_id,numero_ddt,data_ricezione,destinazione) values ('+vals+'); select pg_sleep('+str(hold)+'); commit;')
a,b=qa.parallel(lambda:run(number+'/A','2026-10-07',1),lambda:run(number+'A','2026-10-07'))
print('stesso numero normalizzato, inserimenti riusciti:',sum(x.returncode==0 for x in (a,b)))
if sum(x.returncode==0 for x in (a,b))!=1: raise RuntimeError((a.stderr,b.stderr))
c=run(number+'A','2025-10-07')
print('stesso numero in anno diverso consentito:',c.returncode==0)
if c.returncode:raise RuntimeError(c.stderr)
