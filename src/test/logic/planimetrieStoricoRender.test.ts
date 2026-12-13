import { expect, it, vi } from "vitest";
import { elencaRenderDellaPianta } from "@/lib/planimetrie/render/renderDallaPianta";

const db = vi.hoisted(() => ({
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  range: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => db },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));

it("carica anche le immagini storiche oltre la prima pagina per la stessa azienda e pianta", async () => {
  db.range.mockResolvedValueOnce({data: Array.from({length:200}, (_,i)=>({id:String(i)}))})
    .mockResolvedValueOnce({data:[{id:"ultima"}]});
  const rows=await elencaRenderDellaPianta("azienda", "pianta");
  expect(rows).toHaveLength(201);
  expect(rows.at(-1)?.id).toBe("ultima");
  expect(db.range.mock.calls).toEqual([[0,199],[200,399]]);
  expect(db.eq.mock.calls).toEqual(Array(2).fill([
    ["company_id","azienda"],
    ["config->planimetria->>planimetria_id","pianta"],
  ]).flat());
});
it("non mostra come completa una galleria parziale",async()=>{
  db.range.mockResolvedValueOnce({data:Array(200).fill({id:"r"})})
    .mockResolvedValueOnce({error:new Error("offline")});
  await expect(elencaRenderDellaPianta("azienda","pianta")).rejects.toThrow("Render della pianta non disponibili");
});
