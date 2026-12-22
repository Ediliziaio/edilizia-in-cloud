import { describe, expect, it } from "vitest";
import { generaComputoPdf } from "@/lib/computo/esportaComputo";
import { bozzaVuota, voceVuota, vociDaBozza } from "@/lib/computo/editorNativo";
import { valoriCampiComputo } from "@/lib/computo/testiDocumentoComputo";

const voci = vociDaBozza({ ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Posa", quantita: "1", prezzo: "100" }] });
const testo = `# Termini\n\n## 1. Oggetto\n**Mario Rossi** affida i lavori *descritti* a ++Edilizia Srl++ ${"testo lungo ".repeat(14)}**in grassetto** fine.\n- punto **forte**`;
describe("contratto nel PDF", () => {
  it.each([["cliente", { presentazione: "preventivo" }], ["tecnico", { impaginazione: "primus" }]] as const)("formato %s: grassetti veri, nessun segno stampato", async (nome, x) => {
    const doc = await generaComputoPdf(voci, { titolo: "Prova", condizioniContrattuali: testo, ...x } as never);
    if (process.env.PDF_PROVA) (await import("node:fs")).writeFileSync(`${process.env.PDF_PROVA}/${nome}.pdf`, Buffer.from(doc.output("arraybuffer")));
    const pdf = doc.output();
    expect(pdf).not.toMatch(/\((?:#|[^)]*(?:\*\*|\+\+))[^)]*\) Tj/);
    expect(pdf).toMatch(/\(Mario \) Tj[\s\S]*\(Rossi\) Tj/);
    expect(pdf).toMatch(/\(descritti\) Tj/);
    expect(pdf).toMatch(/\(Termini\) Tj/);
  });
  it("dice all'editor che cosa scriverà al posto dei campi", () => {
    const v = valoriCampiComputo({ titolo: "x", committente: "Mario Rossi", azienda: "Edilizia S.r.l." } as never, voci, ["cliente.nome_completo", "azienda.ragione_sociale", "cantiere.indirizzo"]);
    expect(v).toEqual({ "cliente.nome_completo": "Mario Rossi", "azienda.ragione_sociale": "Edilizia S.r.l.", "cantiere.indirizzo": "" });
  });
});
