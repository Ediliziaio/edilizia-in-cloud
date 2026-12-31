// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

const sandbox = vi.hoisted(() => ({ model:vi.fn(), access:vi.fn(), payment:vi.fn() }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts",()=>({aiRouterComplete:sandbox.model}));
vi.mock("../../../supabase/functions/_shared/auth.ts",()=>({
  requireAuth:async()=>({userId:"test",supabaseAdmin:{}}), requireCompanyAccess:sandbox.access
}));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts",()=>({gateAiPayment:sandbox.payment}));
vi.mock("../../../supabase/functions/_shared/headers.ts",()=>({
  getCorsHeaders:()=>({}),jsonResponse:(data:unknown,status:number)=>Response.json(data,{status}),
  errorResponse:(error:string,status:number)=>Response.json({error},{status}),
}));

let serve:(request:Request)=>Promise<Response>;
beforeAll(async()=>{
  vi.stubGlobal("Deno",{serve:(fn:typeof serve)=>{serve=fn;}});
  // Carica il gestore Deno senza includerne le dipendenze nel progetto TypeScript del frontend.
  await vi.importActual("../../../supabase/functions/ai-genera-automazione/index.ts");
});
afterAll(()=>vi.unstubAllGlobals());
beforeEach(()=>vi.resetAllMocks());

const task={id:"crea_task",label:"Attività"};
const trigger={id:"preventivo_senza_risposta",label:"Preventivo"};
const contatto={id:"contatto_creato",label:"Contatto"};
const base={company_id:"sandbox",graph_version:2,triggers:[trigger,contatto],actions:[task],
  descrizione:"Quando invio un preventivo, attendi 3 giorni e se è ancora aperto crea un’attività"};
const proposta={name:"Richiama",trigger:{...trigger,days:3},steps:[{...task,taskTitle:"Verifica il preventivo"}]};
const genera=(output:unknown,extra:Record<string,unknown>={})=>{
  sandbox.model.mockResolvedValueOnce({content:JSON.stringify(output)});
  return serve(new Request("http://localhost/ai-genera-automazione",{method:"POST",body:JSON.stringify({...base,...extra})}));
};

it("verifica il preventivo al giorno richiesto e conserva la revisione",async()=>{
  const risposta=await genera(proposta);
  expect(risposta.status).toBe(200);
  const piano=await risposta.json();
  expect(piano.nodes).toHaveLength(2);
  expect(piano.nodes[0].configJson.giorni_senza_risposta).toBe(3);
  const nuova=await genera({...proposta,trigger:{...trigger,days:5}},
    {precedente:piano,descrizione:base.descrizione+"\nModifica richiesta: Verifica dopo 5 giorni"});
  expect((await nuova.json()).nodes[0].configJson.giorni_senza_risposta).toBe(5);
  expect(sandbox.model.mock.calls[1][0].messages[1].content).toContain("Verifica il preventivo");
});
it.each([
  [{unsupported:true},422], [null,502], [{...proposta,name:42},502],
  [{...proposta,trigger:{...trigger,days:4}},422], [{...proposta,steps:[{id:"inventato"}]},422],
  [{...proposta,steps:[{kind:"delay",duration:3,unit:"giorni"},task]},422],
] as const)("rifiuta la proposta non utilizzabile %#",async(output,status)=>{
  const response=await genera(output);
  expect(response.status).toBe(status);
  expect((await response.json()).nodes).toBeUndefined();
});
it("permette di rimuovere esplicitamente l’attesa ma impedisce omissioni silenziose",async()=>{
  const descrizione="Per il nuovo contatto attendi 2 ore e crea una attività";
  const risposta={...proposta,trigger:contatto};
  expect((await genera(risposta,{descrizione})).status).toBe(422);
  expect((await genera(risposta,{precedente:proposta,descrizione:descrizione+"\nModifica richiesta: togli l’attesa"})).status).toBe(200);
});
it("non chiama il modello se il catalogo è incompleto o se manca accesso",async()=>{
  expect((await genera(proposta,{actions:[null]})).status).toBe(400);
  sandbox.access.mockRejectedValueOnce(new Response("",{status:403}));
  expect((await genera(proposta)).status).toBe(403);
  expect(sandbox.model).not.toHaveBeenCalled();
});
