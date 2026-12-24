/**
 * PRG-11 e PRG-12 — rete, server, permesso e conflitto sono cose diverse (24/12/2026).
 *
 * Le forme degli errori sono quelle vere: postgrest-js restituisce una richiesta caduta come
 * { message: "TypeError: Failed to fetch", code: "" }, Safari come «Load failed».
 */
import { describe, expect, it } from "vitest";
import { conflittoDiVersione } from "@/hooks/useProgrammazioneGiornata";
import { elencoFonti, RETE_ASSENTE, riprovabile, testoLettura, testoSalvataggio, tipoErrore, type TipoErrore } from "@/lib/programmazione/errori";

const CASI: [string, unknown, TipoErrore][] = [
  ["richiesta caduta su Chrome", { message: "TypeError: Failed to fetch", code: "", details: "", hint: "" }, "rete"],
  ["richiesta caduta su iPhone", { message: "TypeError: Load failed", code: "" }, "rete"],
  ["richiesta caduta su Firefox", new TypeError("NetworkError when attempting to fetch resource."), "rete"],
  ["telefono senza rete", RETE_ASSENTE, "rete"],
  ["errore del server", { message: "Internal Server Error", code: "500" }, "server"],
  ["tempo massimo superato", { message: "TimeoutError: Supabase request timeout after 15000ms", code: "" }, "server"],
  ["interrogazione interrotta", { message: "canceling statement due to statement timeout", code: "57014" }, "server"],
  ["permesso che manca", { message: "Non hai il permesso di modificare la programmazione.", code: "42501" }, "permesso"],
  ["sessione scaduta", { message: "JWT expired", code: "PGRST303" }, "sessione"],
  ["collega arrivato prima", { message: "La giornata è cambiata", code: "PT409" }, "conflitto"],
  ["collega nello stesso istante", { message: "could not serialize access", code: "40001" }, "conflitto"],
  ["dato rifiutato", { message: "Giornata non valida.", code: "22023" }, "dati"],
  ["prima salva la giornata", { message: "Prima salva la giornata.", code: "P0002" }, "dati"],
];

describe("che cosa è andato storto", () => {
  it.each(CASI)("%s", (_nome, errore, tipo) => expect(tipoErrore(errore)).toBe(tipo));

  it("si riprova da soli solo dove lo stesso invio può riuscire", () => {
    expect(CASI.filter(([, e]) => riprovabile(e)).map(([, , t]) => t)).toEqual(["rete", "rete", "rete", "rete", "server", "server", "server"]);
  });

  it("il conflitto è lo stesso per il salvataggio e per i testi", () => {
    for (const [nome, e, tipo] of CASI) expect(conflittoDiVersione(e), nome).toBe(tipo === "conflitto");
  });
});

describe("cosa legge chi programma", () => {
  it("errore di rete o del server: il testo non parla di permessi", () => {
    for (const [nome, e, tipo] of CASI.filter(([, , t]) => t === "rete" || t === "server")) {
      expect(testoLettura(e), nome).not.toMatch(/permess/i);
      expect(testoSalvataggio(e), nome).not.toMatch(/permess/i);
      expect(testoLettura(e), nome).toMatch(tipo === "rete" ? /connessione/i : /server/i);
    }
  });

  it("permesso che manca: il testo non parla di connessione e dice quale", () => {
    const e = { message: "Non hai il permesso di modificare la programmazione.", code: "42501" };
    expect(testoLettura(e)).toContain("«Operai»");
    expect(testoSalvataggio(e)).toBe("Non salvato. Non hai il permesso di modificare la programmazione.");
    expect(testoSalvataggio(e)).not.toMatch(/connessione|riprovo/i);
  });

  it("«Riprovo da solo» si promette solo quando succede davvero", () => {
    for (const [nome, e] of CASI) expect(/riprovo da solo/i.test(testoSalvataggio(e)), nome).toBe(riprovabile(e));
  });

  it("le fonti ferme si nominano, e quando sono tante si contano", () => {
    expect(elencoFonti(["sopralluoghi"])).toBe("sopralluoghi");
    expect(elencoFonti(["sopralluoghi", "assistenze", "mezzi"])).toBe("sopralluoghi, assistenze e mezzi");
    expect(elencoFonti(["a", "b", "c", "d", "e", "f"])).toBe("a, b, c e altre 3 fonti");
    expect(elencoFonti([])).toBe("");
  });
});
