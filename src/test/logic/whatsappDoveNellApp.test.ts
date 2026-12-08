// «Dove lo vedo nell'app?» → il percorso vero nel gestionale, niente link e niente menu inventati (08/12/2026).
import { describe, expect, it } from "vitest";
import { conPercorsoCommesse } from "../../../supabase/functions/whatsapp-ai-processor/silvio";
import { senzaPercorsiMenu } from "../../../supabase/functions/whatsapp-ai-processor/esitoSenzaStrumento";
import { eDomandaDove, PERCORSO_NON_NOTO, percorsoCommessa, PERCORSI_APP, soloIlPercorso } from "../../../supabase/functions/whatsapp-ai-processor/doveNellApp";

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

describe("a «dove lo trovo?» solo il percorso (risposte vere dell'08/12)", () => {
  it("toglie la descrizione inventata della pagina e lascia il percorso", () => {
    const r = "Nel gestionale vai a:\n\n*Finanza → Scadenzario*\n\nLì vedi tutte le scadenze di pagamento dei clienti, ordinate per data. Puoi filtrarle per cliente, commessa o stato (da incassare, scadute, pagate).";
    expect(soloIlPercorso("Dove vedo le scadenze dei pagamenti dei clienti?", r)).toBe("Nel gestionale vai a:\n\n*Finanza → Scadenzario*");
  });
  it("tiene il passaggio «cerca» e toglie il «lì trovi…»", () => {
    const r = "Nel gestionale vai a:\n\n*Cantieri & Lavori → Commesse*\n\nPoi cerca *Marchetti* (o il codice *ORD-2026-037*) e apri la commessa. Lì trovi avanzamento, rapportini, foto, fasi e tutto il dettaglio del cantiere.";
    expect(soloIlPercorso("Dove vedo nel gestionale il cantiere di Marchetti?", r)).toBe(
      "Nel gestionale vai a:\n\n*Cantieri & Lavori → Commesse*\n\nPoi cerca *Marchetti* (o il codice *ORD-2026-037*) e apri la commessa.",
    );
  });
  it("una sezione inventata diventa «non lo so»", () => {
    const r = "Quella si fa dall'app, nella sezione *Impostazioni* o *Profilo* (dipende da come è organizzato il menu). Lì trovi i dati personali.";
    expect(soloIlPercorso("Dove imposto la firma delle email?", r)).toBe(PERCORSO_NON_NOTO);
    expect(soloIlPercorso("Dove cambio il logo che esce sui preventivi?", "Vai nella pagina *Dati azienda*.")).toBe(PERCORSO_NON_NOTO);
  });
  it("le altre domande non si toccano", () => {
    const r = "Lì trovi il capocantiere, chiedi a lui.";
    expect(soloIlPercorso("Chi c'è oggi da Marchetti?", r)).toBe(r);
    expect(eDomandaDove("Dove si trova il cantiere di Marchetti?")).toBe(false);
    expect(eDomandaDove("come ci arrivo nel gestionale?")).toBe(true);
  });
});
