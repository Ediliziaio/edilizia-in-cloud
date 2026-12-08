// «Dove lo vedo nell'app?» → il percorso vero nel gestionale, niente link e niente menu inventati (08/12/2026).
import { describe, expect, it } from "vitest";
import { conPercorsoCommesse } from "../../../supabase/functions/whatsapp-ai-processor/silvio";
import { senzaPercorsiMenu } from "../../../supabase/functions/whatsapp-ai-processor/esitoSenzaStrumento";
import { percorsoCommessa, PERCORSI_APP } from "../../../supabase/functions/whatsapp-ai-processor/doveNellApp";

const ID = "42d3bedd-ef20-4722-86f0-24f590f9ed10";
const PERCORSO = "Cantieri & Lavori → Commesse → cerca ORD-2026-037 → scheda Cantiere";

describe("percorso della commessa nei dati letti", () => {
  it("aggiunge il percorso a ogni commessa letta, senza link", () => {
    const d = conPercorsoCommesse({ commesse: [{ order_id: ID, order_code: "ORD-2026-037", description: "Cartongesso" }] }) as { commesse: Array<Record<string, unknown>> };
    expect(d.commesse[0].dove_nell_app).toBe(PERCORSO);
    expect(JSON.stringify(d)).not.toContain("https://");
  });
  it("vale anche con l'id della commessa", () => {
    expect((conPercorsoCommesse({ id: ID, order_code: "ORD-1" }) as Record<string, unknown>).dove_nell_app).toBe(percorsoCommessa("ORD-1"));
  });
  it("non tocca ciò che non è una commessa, né gli elenchi lunghi", () => {
    expect(conPercorsoCommesse({ id: ID, nome: "Giulia" })).toEqual({ id: ID, nome: "Giulia" });
    const lungo = Array.from({ length: 11 }, (_, i) => ({ id: ID, order_code: `ORD-${i}` }));
    expect(conPercorsoCommesse(lungo)).toBe(lungo);
    expect(conPercorsoCommesse("testo")).toBe("testo");
  });
});

describe("il filtro dei menu lascia passare solo i percorsi veri", () => {
  it("il percorso della commessa resta, anche in grassetto", () => {
    expect(senzaPercorsiMenu(`Lo trovi in ${PERCORSO}.`)).toBe(`Lo trovi in ${PERCORSO}.`);
    expect(senzaPercorsiMenu(`Vai in *${PERCORSO}*`)).toBe(`Vai in *${PERCORSO}*`);
  });
  it("le voci del menu vero restano", () => {
    expect(senzaPercorsiMenu(`Apri ${PERCORSI_APP.scadenzario}.`)).toBe(`Apri ${PERCORSI_APP.scadenzario}.`);
  });
  it("un percorso inventato sparisce come prima, anche accanto a uno vero", () => {
    const testo = `Il cantiere: ${PERCORSO}. Gli incassi in *Economia → Incassi*.`;
    const fuori = senzaPercorsiMenu(testo);
    expect(fuori).toContain(PERCORSO);
    expect(fuori).not.toContain("Economia → Incassi");
  });
});
