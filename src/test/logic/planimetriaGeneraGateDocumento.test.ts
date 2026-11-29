import { describe, expect, it } from "vitest";
import { bagnoVerificatoSintetico } from "../fixtures/bagnoDaVerificare";
import { generaPlanimetria, persistiControlliDocumento } from "../../../supabase/functions/planimetria-genera/genera";
import type { PiantaGenerata } from "../../../supabase/functions/planimetria-genera/generazione";
import { scalaModelloDaVerificare, validaPlanimetria } from "../../../shared/planimetrie/modello";
import { controlloPrimaDellUso, esigiVerificaDocumento, verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento";
import { esportaFascicolo } from "@/lib/planimetrie/fascicoloPdf";

/** Regressione sintetica del difetto emerso nel collaudo reale: non è un risultato di autodetection. */
function letturaProvvisoria(): PiantaGenerata {
  const planimetria = bagnoVerificatoSintetico();
  planimetria.livelli[0].fatto.aperture = [];
  return { planimetria, generazione: {
    ingresso: "documento", scala: { metodo: "quota_letta", cm_per_unita: 1.1455, da_confermare: true },
    avvisi: ["Il confronto con la fonte non conferma le aperture."], superfici_scritte: {}, sorgente_path: null, sfondo_dxf: null,
    aperture_da_rivedere: 3, verifica_aperture: { controllate: true, confermate: 0, escluse: 13, dubbie: 0 },
  } };
}

describe("importazione: i dubbi sopravvivono ai metadati della risposta", () => {
  it("conserva la bozza modificabile ma la scala resta da riscontrare anche salvando il solo documento", () => {
    const g = persistiControlliDocumento(letturaProvvisoria());
    const riaperta = JSON.parse(JSON.stringify(g.planimetria));
    expect(validaPlanimetria(riaperta).ok).toBe(true);
    expect(riaperta.livelli[0].fatto.locali).toHaveLength(1);
    expect(riaperta.livelli[0].fatto.aperture).toHaveLength(0);
    expect(scalaModelloDaVerificare(riaperta.livelli[0])).toBe(true);
    for (const uso of ["3d", "render", "computo", "pdf"] as const) {
      expect(controlloPrimaDellUso(riaperta, uso).correzioni.some((v) => /scala/.test(v.descrizione))).toBe(true);
      expect(() => esigiVerificaDocumento(riaperta, uso)).toThrow(/scala/);
    }
  });
  it("non nasconde i vani esclusi dietro una conferma generica precedente né duplica i controlli", () => {
    const g = persistiControlliDocumento(letturaProvvisoria());
    const d = persistiControlliDocumento(g).planimetria;
    expect(d.letturaDocumento?.verifiche?.filter((v) => v.id === "lettura-aperture-non-confermate")).toHaveLength(1);
    expect(controlloPrimaDellUso(d, "pdf").daVerificare).toContainEqual(expect.objectContaining({
      id: "lettura-aperture-non-confermate", descrizione: expect.stringMatching(/13 vani.*3 non agganciati/),
    }));
  });
  it("l’esportatore definitivo reale respinge la bozza prima di caricare immagini e render", async () => {
    const documento = persistiControlliDocumento(letturaProvvisoria()).planimetria;
    let letture = 0;
    await expect(esportaFascicolo({ documento, titolo: "Regressione sintetica", versione: 1, ambito: "fatto", renders: [],
      cartiglio: { azienda: { nome: "Test locale" }, data: new Date("2026-11-29T12:00:00Z") },
      leggiDocumentoOriginale: async () => { letture++; return null; },
    })).rejects.toThrow(/Prima di PDF.*scala/);
    expect(letture).toBe(0);
  });
  it("preserva i metri quadri della fonte come controlli specifici del contorno, senza adattare la casa", () => {
    const g = letturaProvvisoria(); const c = g.planimetria.livelli[0].fatto.locali[0];
    const prima = JSON.stringify(c.contorno);
    g.generazione.superfici_scritte[c.id] = 34.4;
    const d = persistiControlliDocumento(g).planimetria;
    expect(JSON.stringify(d.livelli[0].fatto.locali[0].contorno)).toBe(prima);
    expect(verificheDelDocumento(d)).toContainEqual(expect.objectContaining({ superficieLegenda: { mq: 34.4, unitaIncerta: false }, riferimento: expect.objectContaining({ oggettoId: c.id, campo: "contorno" }) }));
  });
  it("non imposta una scala provvisoria su una misura utente esplicita o su una descrizione", () => {
    const g = letturaProvvisoria();
    g.generazione.scala = { metodo: "misura_utente", cm_per_unita: 1, da_confermare: false };
    expect(persistiControlliDocumento(g).planimetria.livelli[0].riscontroScala).toBeUndefined();
    g.generazione.ingresso = "descrizione";
    expect(persistiControlliDocumento(g)).toBe(g);
  });
  it("il percorso nativo restituisce una bozza con gate persistente anche quando il revisore respinge tutte le aperture", async () => {
    const lettura = { sistema: "immagine", leggibile: true, locali: [{ nome: "Camera", contorno: [[100,100],[500,100],[500,500],[100,500]] }], aperture: [{ tipo: "porta", da: [100,200], a: [100,280] }] };
    const esito = await generaPlanimetria({ ingresso: "documento", file: { dataUrl: "data:image/png;base64,SINTETICO", mime: "image/png", larghezza: 1000, altezza: 1000 } }, async (_messaggi, n) => ({ modello: "test sintetico", testo: JSON.stringify(n === 3 ? { aperture: [] } : lettura) }));
    if (esito.ok === false) throw new Error(esito.messaggio);
    expect(esito.pianta.generazione.verifica_aperture?.escluse).toBe(1);
    expect(esito.pianta.planimetria.livelli[0].fatto.aperture).toHaveLength(0);
    expect(scalaModelloDaVerificare(esito.pianta.planimetria.livelli[0])).toBe(true);
    expect(controlloPrimaDellUso(esito.pianta.planimetria, "pdf").daVerificare.some((v) => v.id === "lettura-aperture-non-confermate")).toBe(true);
  });
});
