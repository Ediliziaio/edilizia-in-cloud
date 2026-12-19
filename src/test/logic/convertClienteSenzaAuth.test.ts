import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import {DbMinimo,denoFinto} from '../helpers/edgeFinto';
const rt=vi.hoisted(()=>({db:null as unknown as DbMinimo,create:vi.fn(),mail:vi.fn()}));
vi.mock('https://esm.sh/@supabase/supabase-js@2',()=>({createClient:()=>rt.db}));
vi.mock('../../../supabase/functions/_shared/auth.ts',()=>({requireAuth:async()=>({userId:'actor',supabaseAdmin:rt.db}),requireRole:async()=>{},requireCompanyAccess:async()=>({})}));
vi.mock('../../../supabase/functions/_shared/amministraAzienda.ts',()=>({richiediAmministratoreAzienda:async()=>{}}));
vi.mock('../../../supabase/functions/_shared/sendEmailUnified.ts',()=>({sendEmailUnified:()=>rt.mail()}));
vi.mock('../../../supabase/functions/_shared/getBranding.ts',()=>({getBrandingForCompany:async()=>({siteUrl:'https://example.invalid'})}));
beforeEach(()=>{vi.resetModules();rt.db=new DbMinimo();rt.create.mockReset().mockResolvedValue({data:{user:{id:'portal-user'}},error:null});rt.mail.mockReset().mockResolvedValue({ok:true});rt.db.tabelle.companies=[{id:'a',name:'A',customer_portal_enabled:false}];rt.db.tabelle.marketing_contacts=[{id:'contact',company_id:'a',customer_profile_id:null}];rt.db.rpcs.converti_contatto_atomico = ({scheda}) => {
 const row = scheda as Record<string,unknown>;
 rt.db.tabelle.profiles = [{...row,deleted_at:null}];
 rt.db.tabelle.marketing_contacts[0].customer_profile_id = row.id;
 return row.id;
}; Object.assign(rt.db,{auth:{admin:{createUser:rt.create,deleteUser:vi.fn().mockResolvedValue({error:null})}}});});
afterEach(()=>vi.unstubAllGlobals());
async function converti(extra: Record<string,unknown> = {}){const d=denoFinto();vi.stubGlobal('Deno',d.finto);const file='../../../supabase/functions/convert-contact-to-customer/index.ts';await import(/* @vite-ignore */file);const response=await d.gestore()!(new Request('https://example.invalid',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contact_id:'contact',company_id:'a',first_name:'Mario',last_name:'Rossi',email:'mario@example.invalid',...extra})}));return {status:response.status,data:await response.json()};}
describe('Conversione contatto senza portale',()=>{
 it('conserva anagrafica e collegamento senza creare Auth, password o inviare email',async()=>{const r=await converti();expect(r.status).toBe(200);expect(r.data.portal_account_created).toBe(false);expect(r.data.password).toBeNull();expect(rt.create).not.toHaveBeenCalled();expect(rt.mail).not.toHaveBeenCalled();expect(rt.db.tabelle.profiles[0]).toMatchObject({id:r.data.customer_id,email:'mario@example.invalid',is_blocked:true,portal_disabled:true});expect(rt.db.tabelle.marketing_contacts[0].customer_profile_id).toBe(r.data.customer_id);});
 it('crea il login solo se il portale è attivo',async()=>{rt.db.tabelle.companies[0].customer_portal_enabled=true;const r=await converti();expect(r.status).toBe(200);expect(rt.create).toHaveBeenCalledOnce();expect(r.data.customer_id).toBe('portal-user');expect(rt.mail).toHaveBeenCalledOnce();});
});

it("non crea due clienti né invia due inviti al secondo tentativo", async()=>{
 rt.db.tabelle.companies[0].customer_portal_enabled=true;
 const primo=await converti(); vi.resetModules(); const secondo=await converti();
 expect(primo.data.password).toBeNull();
 expect(secondo.data).toMatchObject({already_linked:true,customer_id:primo.data.customer_id});
 expect(rt.create).toHaveBeenCalledOnce(); expect(rt.mail).toHaveBeenCalledOnce();
});
it("società senza referente e senza email, partita IVA separata",async()=>{
 const r=await converti({business_name:"Impresa",first_name:"",last_name:"",email:"",vat_number:"IT12345678901",country:"Svizzera"});
 expect(r.status).toBe(200);
 expect(rt.db.tabelle.profiles[0]).toMatchObject({vat_number:"12345678901",fiscal_code:null,country:"Svizzera",last_name:"Impresa"});
});
it("non invia inviti se manca la conferma",async()=>{
 rt.db.tabelle.companies[0].customer_portal_enabled=true;
 rt.db.rpcs.converti_contatto_atomico=()=>null;
 expect((await converti()).status).toBe(503);
 expect(rt.mail).not.toHaveBeenCalled();
});
it("rifiuta il contatto di un’altra azienda",async()=>{
 rt.db.tabelle.marketing_contacts[0].company_id="b";
 expect((await converti()).status).toBe(403);
 expect(rt.db.rpcChiamate).toHaveLength(0);
});
