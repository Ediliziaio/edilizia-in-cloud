/** Quello che si legge sui fogli: le aperture che restano, e i lavori senza il nome della stanza ripetuto. */
import { describe, expect, it } from "vitest";
import { contaAperture } from "@/lib/planimetrie/abachi";
import { chiaveLavoro, nomeNellaStanza } from "@/lib/planimetrie/primaEDopo";
import { piantaCollaudo, piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";
import type { StatoPianta } from "../../../shared/planimetrie/modello";

describe("contaAperture", () => {
  it("oggi le conta tutte e non parla di rimozioni", () => {
    const { fatto } = piantaCollaudo().livelli[0];
    expect(contaAperture(fatto)).toEqual({ presenti: fatto.aperture.length, daRimuovere: 0, frase: `${fatto.aperture.length} aperture` });
  });
  it("nel progetto tiene a parte quelle da rimuovere, anche se spariscono con la loro parete", () => {
    const stato = piantaCollaudoConVariante().livelli[0].proposte[0] as StatoPianta;
    const segnate = stato.aperture.filter((a) => a.stato === "da_demolire").length;
    expect(segnate).toBe(1);
    const n = stato.aperture.length;
    expect(contaAperture(stato).frase).toBe(`${n - 1} aperture, 1 da rimuovere`);
    // la stessa porta non segnata, ma dentro il tramezzo che si demolisce: il conto non cambia
    const soloMuro = { ...stato, aperture: stato.aperture.map((a) => a.stato === "da_demolire" ? { ...a, stato: "esistente" as const } : a) };
    expect(contaAperture(soloMuro)).toMatchObject({ presenti: n - 1, daRimuovere: 1 });
  });
  it("al singolare", () => {
    const { fatto } = piantaCollaudo().livelli[0];
    expect(contaAperture({ muri: fatto.muri, aperture: fatto.aperture.slice(0, 1) }).frase).toBe("1 apertura");
  });
});

describe("nomeNellaStanza", () => {
  it("sotto il titolo della stanza non ripete la stanza", () => {
    expect(nomeNellaStanza("Posa pavimento · Soggiorno", "Soggiorno")).toBe("Posa pavimento");
    expect(nomeNellaStanza("Tinteggiatura · Soggiorno · pareti", "Soggiorno")).toBe("Tinteggiatura · pareti");
  });
  it("tiene il resto: un'altra stanza, una misura, e un nome che è solo la stanza", () => {
    expect(nomeNellaStanza("Porta 80 cm · Camera", "Soggiorno")).toBe("Porta 80 cm · Camera");
    expect(nomeNellaStanza("Soggiorno", "Soggiorno")).toBe("Soggiorno");
    expect(nomeNellaStanza("Massetto", "Soggiorno")).toBe("Massetto");
  });
  it("non tocca la chiave delle spunte già messe", () => {
    const lavoro = { descrizione: "Posa pavimento · Soggiorno", unita: "m²", tipo: "nuovo" } as unknown as Parameters<typeof chiaveLavoro>[1];
    expect(chiaveLavoro("Soggiorno", lavoro)).toContain("Posa pavimento · Soggiorno");
  });
});
