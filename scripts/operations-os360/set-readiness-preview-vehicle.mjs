/** Reversible local-only vehicle scenario. Does not publish or edit a daily plan. */
import{loadNativeRuntime,assertNativeIsolation,nativeSession,nativeRequest}from'../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const session=await nativeSession(v,'admin');
const stato=process.argv.includes('--ripristina')?'in_servizio':'fuori_servizio';
const path='/mezzi?id=eq.d2000000-0000-4000-b000-000000010010&company_id=eq.'+v.companyId+'&nome=eq.'+encodeURIComponent('Furgone dimostrativo OS360')+'&select=id,stato';
const r=await nativeRequest(v,v.ports.rest,path,'PATCH',{stato},{Authorization:'Bearer '+session.access_token,'x-azienda-scheda':v.companyId,'Content-Type':'application/json',Prefer:'return=representation'});const rows=JSON.parse(r.body.toString());
if(r.status!==200||!Array.isArray(rows)||rows.length!==1||rows[0].stato!==stato)throw new Error('Native synthetic vehicle update not verified');
console.log(JSON.stringify({native:true,synthetic:true,vehicle:rows[0].id,stato,programUnchanged:true}));
