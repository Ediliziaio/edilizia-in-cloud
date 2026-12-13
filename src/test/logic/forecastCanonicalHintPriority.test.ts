import{it,expect}from'vitest';
import{emptyForecastSources,buildForecastLedger}from'@/lib/finance/forecastLedger';
import{scadenzeCanonicheForecast}from'@/lib/finance/scadenzeCanonicheForecast';
it('authorized canonical hints remain authoritative when invoice header is readable but the linked NC row is not',()=>{
 const s=emptyForecastSources();s.invoices=[{id:'invoice',total:1000,paid_amount:300,status:'issued',due_date:'2026-03-01'}];
 s.deadlines=[{id:'deadline',invoice_id:'invoice',description:'Authorized deadline',amount:900,paid_amount:300,direction:'entrata',status:'parziale',due_date:'2026-02-01',piano_nc_da_verificare:true,credit_note_applied:false,fattura_netto_canonico:800,fattura_incassato_canonico:300}];
 Object.assign(s,scadenzeCanonicheForecast(s.deadlines,s.invoices));const result=buildForecastLedger(s,'2026-01-04');expect(result.movements).toHaveLength(1);expect(result.movements[0]).toMatchObject({cents:50000,date:null});
});
it('canonical facts are consumed once across two review rows and header contributes only its label',()=>{
 const s=emptyForecastSources();s.invoices=[{id:'invoice',total:1000,paid_amount:300,status:'issued',due_date:'2026-03-01',invoice_number:'QA123',client_company_name:'Visible label',payment_date:'2026-01-03'}];
 s.deadlines=[1,2].map(n=>({id:`deadline${n}`,invoice_id:'invoice',description:'Authorized deadline',amount:450,paid_amount:n===1?300:0,direction:'entrata',status:'parziale',due_date:'2026-02-01',piano_nc_da_verificare:true,credit_note_applied:false,fattura_netto_canonico:'800',fattura_incassato_canonico:'300'}));Object.assign(s,scadenzeCanonicheForecast(s.deadlines,s.invoices));const result=buildForecastLedger(s,'2026-01-04');expect(result.movements).toHaveLength(1);expect(result.movements[0]).toMatchObject({id:'scadenza-fonte:invoice',cents:50000,date:null,counterparty:'Visible label'});expect(result.movements[0].description).toContain('QA123');expect(result.collected).toHaveLength(0);
});
it('legacy review rows without canonical hints retain the visible-invoice fallback',()=>{
 const s=emptyForecastSources();s.invoices=[{id:'invoice',total:1000,paid_amount:300,status:'issued',due_date:'2026-03-01'}];s.deadlines=[{id:'deadline',invoice_id:'invoice',description:'Legacy row',amount:900,paid_amount:300,direction:'entrata',status:'parziale',due_date:'2026-02-01',piano_nc_da_verificare:true}];Object.assign(s,scadenzeCanonicheForecast(s.deadlines,s.invoices));const result=buildForecastLedger(s,'2026-01-04');expect(result.movements).toHaveLength(1);expect(result.movements[0]).toMatchObject({id:'fattura:invoice',cents:70000,date:null});
});
it.each([{label:'complete NC plan with no visible NC header',amount:800,headerPaid:300,noteApplied:true,residual:500},{label:'complete plan without NC and stale header paid0',amount:1000,headerPaid:0,noteApplied:false,residual:700}])('$label preserves canonical partial residual once and its proved date',({amount,headerPaid,noteApplied,residual})=>{
 const s=emptyForecastSources();s.invoices=[{id:'invoice',total:1000,paid_amount:headerPaid,status:'issued',due_date:'2026-03-01'}];
 s.deadlines=[{id:'deadline',invoice_id:'invoice',description:'Authorized complete deadline',amount,paid_amount:300,direction:'entrata',status:'parziale',due_date:'2026-02-01',piano_nc_da_verificare:false,credit_note_applied:noteApplied,fattura_netto_canonico:amount,fattura_incassato_canonico:300}];
 Object.assign(s,scadenzeCanonicheForecast(s.deadlines,s.invoices));const result=buildForecastLedger(s,'2026-01-04');expect(result.movements).toHaveLength(1);expect(result.movements[0]).toMatchObject({id:'scadenza:deadline',cents:residual*100,date:'2026-02-01',direction:'in'});expect(result.movements.some(m=>m.id==='fattura:invoice')).toBe(false);
});
