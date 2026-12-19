import { describe, expect, it } from "vitest";
import { memoryAnswer, previewMemory, type PreviewRow } from "@/components/ai/memoryPreview";
const base: PreviewRow = {
  id:"1", company_id:"a", user_id:null, persona_key:"sales", content:"Cemento",
  memory_type:"fact", enabled:true, source:null, confidence:0.9, created_at:"2026-01-01",
};
const run = (rows:PreviewRow[]) => previewMemory(rows,"a","me","sales","cemento",Date.UTC(2026,1,1));
describe("Simulatore memoria", () => {
  it.each([{company_id:"b"},{user_id:"other"},{source:"demo_coverage"},{isDemoPreview:true},{persona_key:"hr"}])("non espone né conta %o", patch => {
    expect(run([{...base,...patch}])).toEqual({selected:[],eligible:0,excluded:0});
  });
  it("applica scadenza, disattivazione e confidenza", () => {
    expect(run([{...base,expires_at:"2026-02-01"},{...base,confidence:null},{...base,enabled:false}]).excluded).toBe(3);
  });
  it("condivide solo preferenze esplicite", () => {
    const shared = {...base,persona_key:"hr",shared_with_assistants:true,source:"user_explicit"};
    expect(run([shared,{...shared,memory_type:"preference",id:"ok"}]).selected.map(r=>r.id)).toEqual(["ok"]);
  });
  it("seleziona cinque senza duplicati fra venti recenti", () => {
    const rows = Array.from({length:21},(_,i)=>({...base,created_at:new Date(1000*i).toISOString(),id:String(i),content:i ? "nota "+i : "cemento"}));
    expect(run([...rows,rows[20]]).selected.map(r=>r.id)).toEqual(["20","19","18","17","16"]);
  });
});

it("riconosce una domanda senza confondere le parole introduttive con il contenuto", async () => {
  const { memoryTerms } = await import("@/components/ai/memoryPreview");
  expect(memoryTerms("Quali sono i nostri fornitori?")).toEqual(["fornitori"]);
});
it("propone una preferenza ripetuta anche con punteggiatura diversa", async () => {
  const { preferenzaRipetuta } = await import("../../../supabase/functions/_shared/memorySelection");
  const user = {role:"user",content:"Non usare emoji"};
  expect(preferenzaRipetuta([user,{...user,content:"Non usare emoji."}])).toBe("Non usare emoji.");
});
it("limita le fonti per azienda, persona, validità e pertinenza",()=>{
  const rows=[base,...[{company_id:"b"},{user_id:"other"},{enabled:false},{confidence:0.1},{persona_key:"hr"},{source:"demo_test"},{expires_at:"2025-01-01"}].map(p=>({...base,...p}))];
  const ask=(q:string)=>memoryAnswer(rows,"a","me","sales",q,Date.UTC(2026,1,1));
  expect(ask("Cemento")).toHaveLength(1);
  expect(ask("Cemento recenti")).toHaveLength(0);
  expect(ask("Cemento Bianchi")).toHaveLength(0);
});
