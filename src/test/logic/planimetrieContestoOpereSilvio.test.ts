import { describe, expect, it, vi } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria, Proposta } from "../../../shared/planimetrie/modello.ts";
import { creaInterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi.ts";
import { leggiRiepilogoOpereChat, LIMITI_CONTESTO_OPERE, riepilogoOpereChat } from "../../../shared/planimetrie/contestoOpere.ts";
import { leggiContestoChatProgetto, leggiRispostaChatProgetto } from "../../../shared/planimetrie/chatProgetto.ts";
import { coordinaChatProgetto } from "../../../shared/planimetrie/coordinamentoSilvio.ts";
import { contestoChatProgetto } from "@/lib/planimetrie/chatProgetto";

function scenario() {
  const doc = structuredClone(bilocale) as unknown as Planimetria;
  const l = doc.livelli[0], p: Proposta = { ...structuredClone(l.fatto), id: "opere", nome: "Progetto con opere" };
  const locale = p.locali[0];
  p.superficiFiniture = [{ id: "parete-finitura", tipo: "pavimento", nome: "Porzione di finitura", poligono: locale.contorno, localeId: locale.id, quotaCm: 0, origine: "da_documento", strati: [{ id: "strato", nome: "Supporto", funzione: "supporto", spessoreCm: 3, origine: "da_documento" }], fonteProdotto: { url: "https://example.com/scheda", marca: "Produttore test" } }];
  const i = creaInterventoEdilizio("risanamento", "problema-test"); i.oggetti = [{ tipo: "locale", id: locale.id }]; i.datiTecnici.causaIpotesi = "Ipotesi da verificare con il tecnico";
  i.evidenze = [{ id: "foto", titolo: "Foto del problema", tipo: "foto", riferimento: "foto:test" }]; p.interventiEdilizi = [i];
  p.sezioniProgetto = [{ id: "sezione-A", nome: "A-A", taglio: { p1: { x: 0, y: 0 }, p2: { x: 500, y: 0 } } }];
  l.proposte = [p];
  return { doc, p, locale, selezione: { livelloId: l.id, localeId: locale.id, ambito: `progetto:${p.id}` } };
}
describe("contesto consultivo delle opere per Silvio", () => {
  it("trasmette le tre schede native con fonti, origine e verifiche senza trasformarle in istruzioni", () => {
    const { doc, p, selezione } = scenario();
    const c = contestoChatProgetto(doc, selezione)!;
    expect(c.superficiFiniture?.[0]).toMatchObject({ id: "parete-finitura", origine: "da_documento", spessoreCompleto: true, soloLettura: true, fonti: ["https://example.com/scheda", "Produttore test"] });
    expect(c.interventiEdilizi?.[0]).toMatchObject({ id: "problema-test", stato: "bozza", riscontroTecnico: "da_verificare", datiTecnici: { causaIpotesi: "Ipotesi da verificare con il tecnico" }, fonti: ["foto:test"], soloLettura: true });
    expect(c.interventiEdilizi?.[0].verifiche.every(v => v.esito === "attesa")).toBe(true);
    expect(c.interventiEdilizi?.[0].controlli.length).toBeGreaterThan(0);
    expect(c.sezioniProgetto?.[0]).toMatchObject({ id: "sezione-A", nome: "A-A", taglio: p.sezioniProgetto![0].taglio, soloLettura: true });
    expect(leggiContestoChatProgetto(c)).toEqual(c);
  });
  it("rispetta lo stato di fatto e non include le opere della variante in un altro ambito", () => {
    const { doc, selezione } = scenario();
    const c = contestoChatProgetto(doc, { ...selezione, ambito: "fatto" })!;
    expect(c.interventiEdilizi).toBeUndefined(); expect(c.superficiFiniture).toBeUndefined(); expect(c.sezioniProgetto).toBeUndefined();
  });
  it("limita la dimensione del riepilogo e rende esplicito il taglio delle schede", () => {
    const { p } = scenario();
    p.interventiEdilizi = Array.from({ length: 20 }, (_, n) => ({ ...structuredClone(p.interventiEdilizi![0]), id: `problema-${n}` }));
    const c = riepilogoOpereChat(p);
    expect(c.interventiEdilizi).toHaveLength(LIMITI_CONTESTO_OPERE.interventi);
    expect(c.interventiEdilizi?.[0].limiti.join(" ")).toContain("primi dodici");
    expect(leggiRiepilogoOpereChat(c as unknown as Record<string, unknown>)).toEqual(c);
  });
  it("il parser server rifiuta quantità ostili, array e testi oltre limite e scarta chiavi estranee", () => {
    const { p } = scenario(), c = riepilogoOpereChat(p);
    expect(leggiRiepilogoOpereChat({ ...c, comandiNuovi: [{ tipo: "gas" }] })).toEqual(c);
    const eccesso = { ...c, interventiEdilizi: Array(13).fill(c.interventiEdilizi![0]) };
    expect(leggiRiepilogoOpereChat(eccesso)).toBeNull();
    const lunga = structuredClone(c); lunga.interventiEdilizi![0].titolo = "x".repeat(501);
    expect(leggiRiepilogoOpereChat(lunga as unknown as Record<string, unknown>)).toBeNull();
    const numero = structuredClone(c); numero.interventiEdilizi![0].quantita[0].quantita = NaN;
    expect(leggiRiepilogoOpereChat(numero as unknown as Record<string, unknown>)).toBeNull();
    const azione = structuredClone(c); (azione.interventiEdilizi![0] as unknown as { soloLettura: boolean }).soloLettura = false;
    expect(leggiRiepilogoOpereChat(azione as unknown as Record<string, unknown>)).toBeNull();
  });
  it("il parser delle opere respinge discriminanti JSON ostili senza conversioni implicite", () => {
    const { p } = scenario(), c = riepilogoOpereChat(p);
    (c.interventiEdilizi![0] as unknown as Record<string, unknown>).stato = JSON.parse('{"toString":null}');
    expect(() => leggiRiepilogoOpereChat(c as unknown as Record<string, unknown>)).not.toThrow();
    expect(leggiRiepilogoOpereChat(c as unknown as Record<string, unknown>)).toBeNull();
  });
  it("non autorizza nuovi comandi AI per modificare gli interventi e informa il coordinatore", async () => {
    const { doc, selezione } = scenario(), c = contestoChatProgetto(doc, selezione)!;
    expect(leggiRispostaChatProgetto({ testo: "Intervento impostato", modifiche: [{ tipo: "interventoEdilizio", valore: "gas" }] }, c)).toBeNull();
    const esegui = vi.fn(async (ruolo: string, istruzioni: string, dati: string) => {
      const input = JSON.parse(dati);
      expect(input.contesto.interventiEdilizi[0].stato).toBe("bozza");
      if (ruolo === "silvio") { expect(istruzioni).toContain("sono solo lettura"); expect(istruzioni).toContain("comandi nativi"); return JSON.stringify({ testo: "Completa i riscontri nella scheda Interventi edilizi dell’editor.", modifiche: [] }); }
      return JSON.stringify({ ambienteId: "principale", osservazione: "Riscontro tecnico da acquisire." });
    });
    const r = await coordinaChatProgetto("Controlla le opere", c, [], "Coordina", esegui);
    expect(r.risposta?.modifiche).toEqual([]);
    expect(esegui.mock.calls).toHaveLength(3);
  });
  it("segnala i limiti di archivio della manutenzione senza inventare verifiche DB", () => {
    const { p } = scenario(); p.interventiEdilizi = [creaInterventoEdilizio("manutenzione", "installato")];
    const c = riepilogoOpereChat(p).interventiEdilizi![0];
    expect(c.stato).toBe("bozza"); expect(c.limiti.join(" ")).toContain("azienda corrente"); expect(c.riscontroTecnico).toBe("non_richiesto");
  });
});
