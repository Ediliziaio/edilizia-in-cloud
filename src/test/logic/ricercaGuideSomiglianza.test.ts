import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { creaRicerca, type EsitoRicerca, type GuidaIndicizzata } from "@/lib/guide/ricerca";

const { guide } = JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as { guide: GuidaIndicizzata[] };
const vere = creaRicerca(guide);
const mostrate = (e: EsitoRicerca) => (e.tipo === "trovata" ? [e.guida] : e.tipo === "nessuna" ? e.vicine : e.guide).map(g => g.id);

const FINTE: GuidaIndicizzata[] = [
  { id: "ponte", titolo: "Come sposto il trabiccolo zincato?", percorso: "/azienda" },
  { id: "cassetta", titolo: "Come etichetto la cassetta smaltata?", percorso: "/azienda" },
  { id: "sparsa", titolo: "Come lucido il pavimento?", domande: ["dove lascio il trabiccolo"], faq: ["La cassetta va svuotata?"], percorso: "/azienda" },
];

describe("ricerca a pezzi di parola", { timeout: 60_000 }, () => {
  it("due lettere scambiate non fanno perdere la guida", () => {
    expect(mostrate(vere.cerca("quali squadre sono senza lavori assgenati nel calendario")).slice(0, 3)).toContain("204");
    expect(mostrate(vere.cerca("aggiungere un cliete nuovo"))[0]).toBe("cli-nuovo");
  });

  it("saluti e giri di parole non cambiano la guida proposta", () => {
    const secca = mostrate(vere.cerca("mettere un cliente nuovo"))[0];
    expect(mostrate(vere.cerca("ciao scusate volevo sapere come faccio a mettere un cliente nuovo grazie"))[0]).toBe(secca);
  });

  it("propone una guida vicina solo se due parole della domanda stanno nella stessa frase", () => {
    const { cerca } = creaRicerca(FINTE);
    expect(mostrate(cerca("trabicolo zincatto ieri pomeriggio"))[0]).toBe("ponte");
    // «trabiccolo» e «cassetta» stanno in due frasi diverse della stessa guida: è un caso.
    expect(mostrate(cerca("trabiccolo cassetta ieri pomeriggio"))).not.toContain("sparsa");
  });

  it.each(["che tempo fa domani", "ricetta della carbonara", "chi ha vinto la partita ieri sera", "come si cucina il risotto", "ho mal di testa"])("fuori tema non propone niente: «%s»", domanda => {
    expect(vere.cerca(domanda)).toEqual({ tipo: "nessuna", vicine: [] });
  });

  it("non afferma quando le parole scritte portano a un'altra guida", () => {
    // Dimenticare di timbrare non è correggere un rapportino dall'ufficio: si fa scegliere.
    expect(vere.cerca("non ho segnato quando ho staccato").tipo).not.toBe("trovata");
  });
});
