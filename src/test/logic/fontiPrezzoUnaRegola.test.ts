/**
 * Il prezzo di un subappalto lo dice la ditta, da qualunque porta si entri (29/11/2026).
 *
 * Prima la regola dipendeva dall'ingresso: dalla scheda Subappalto serviva il prezzo della
 * ditta, da «Ditte e contratti» una stima nostra riempiva la casella come se fosse sua.
 * Qui si controllano le due cose che tengono la regola unica: cosa decide `prezzoSubappalto`
 * e che i due ingressi mostrino la stessa frase, presa dallo stesso posto.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { prezzoSubappalto } from "@/lib/subappaltatori/prezzoDalComputo";
import { FRASE_FONTI_PREZZO } from "@/lib/subappaltatori/prezziOfferta";

const dialogo = readFileSync("src/components/orders/AffidaContrattoDialog.tsx", "utf8");
const ditteContratti = readFileSync("src/components/orders/DitteContrattiCommessa.tsx", "utf8");

describe("le fonti del prezzo di un subappalto", () => {
  it("non prende per prezzo della ditta una stima nostra", () => {
    const esito = prezzoSubappalto({
      quantita: 10, comprende: "posa", esigiPrezzoDitta: true,
      proposta: { prezzo: 40, origine: "costo_aziendale" },
    });
    expect(esito.valore).toBeNull();
    expect(esito.fonte).toBe("Stima aziendale · da concordare");
  });

  it("prende il prezzo dal listino della ditta", () => {
    const esito = prezzoSubappalto({
      quantita: 10, comprende: "posa", esigiPrezzoDitta: true,
      proposta: { prezzo: 17.5, origine: "listino_ditta" },
    });
    expect(esito).toEqual({ valore: 17.5, fonte: "Listino ditta" });
  });

  it("la regola non dipende più dall’ingresso", () => {
    expect(dialogo).not.toContain("esigiPrezzoDitta: !!partenza");
    expect(dialogo).toContain("esigiPrezzoDitta: true");
  });

  it("la frase sulle fonti è una sola e la mostrano i due ingressi", () => {
    // Scritta in un posto solo: chi la cambia la cambia per entrambi.
    expect(FRASE_FONTI_PREZZO).toContain("Il prezzo lo dice la ditta");
    expect(dialogo).toContain("tr(FRASE_FONTI_PREZZO)");
    expect(dialogo).not.toContain("Le voci di sola posa collegate al listino si precompilano");
    // La sezione dei prezzi non è più riservata al percorso guidato.
    expect(dialogo).toContain("{!soloRichiesta && ditta && <section");
  });

  it("l’ingresso «Ditte e contratti» scrive nello stesso registro delle richieste", () => {
    expect(ditteContratti).toContain("useRegistroSubappaltoLocale");
    expect(ditteContratti).toContain('aggiorna({ tipo: "crea", richiesta: r })');
    // «Usa offerta»: il contratto nasce dalle sole voci quotate dalla ditta.
    expect(ditteContratti).toContain("offerte={offerteDaUsare}");
  });
});
