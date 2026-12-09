/**
 * I campi propri fuori dal rapportino non devono allargare quello che si vede (08/12/2026,
 * Lotto 6). Tre cose che un cambio distratto romperebbe senza che nessun tipo se ne accorga:
 *
 * 1. l'elenco continua a leggere `campo_rapportini` con `COLONNE_RAPPORTINO_CON_AUTORE`, cioè
 *    le colonne che il GRANT per colonna concede — un `select("*")` fallirebbe per TUTTI;
 * 2. i soldi restano fuori: `costo_manodopera` e `presenze_registrate` non entrano
 *    nell'elenco delle colonne e arrivano solo da `rapportini_costi()`;
 * 3. il foglio per il committente non porta fuori un campo con `stampa` «mai» o «interno».
 *
 * Provato anche dal vivo l'08/12/2026, impersonando in transazione annullata:
 * `has_column_privilege` su `campo_rapportini` per `authenticated` → `campi_extra` sì,
 * `costo_manodopera` e `presenze_registrate` no; un utente «customer» dell'azienda vede 0
 * rapportini, quindi 0 valori dei campi.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COLONNE_RAPPORTINO, COLONNE_RAPPORTINO_CON_AUTORE } from "@/lib/campo/colonneRapportino";
import { righeEsportazione, type RigaRapportino } from "@/lib/campo/esportaRapportini";

const elenco = readFileSync("src/components/orders/OrdineRapportiniCampo.tsx", "utf8");

describe("i campi propri negli elenchi non aprono niente di nuovo", () => {
  it("l'elenco legge solo le colonne concesse, campi_extra compreso", () => {
    expect(String(COLONNE_RAPPORTINO)).toContain("campi_extra");
    expect(elenco).toContain(".select(COLONNE_RAPPORTINO_CON_AUTORE)");
    expect(elenco).not.toContain('.from("campo_rapportini").select("*")');
    expect(String(COLONNE_RAPPORTINO_CON_AUTORE)).toContain("campi_extra");
  });

  it("i soldi dei rapportini restano fuori dalle colonne lette dal browser", () => {
    for (const colonna of ["costo_manodopera", "presenze_registrate"]) {
      expect(String(COLONNE_RAPPORTINO)).not.toContain(colonna);
      expect(String(COLONNE_RAPPORTINO_CON_AUTORE)).not.toContain(colonna);
    }
  });

  it("il foglio per il committente non porta fuori i campi «mai» e «interno»", () => {
    const riga: RigaRapportino = {
      data_lavoro: "2026-12-04", stato: "approvato", descrizione_lavori: "Posa", campi_extra: [
        { chiave: "m", etichetta: "Mai fuori", tipo: "text", valore: "segreto", stampa: "mai" },
        { chiave: "i", etichetta: "Solo interno", tipo: "text", valore: "riservato", stampa: "interno" },
        { chiave: "c", etichetta: "Per il cliente", tipo: "text", valore: "va bene", stampa: "cliente" },
      ],
    };
    const { colonne, righe } = righeEsportazione([riga], { destinatario: "committente" });
    expect(colonne).not.toContain("Mai fuori");
    expect(colonne).not.toContain("Solo interno");
    expect(colonne).toContain("Per il cliente");
    expect(righe[0].join(" ")).not.toContain("segreto");
    expect(righe[0].join(" ")).not.toContain("riservato");
  });

  it("chiedere a mano una colonna «mai» non la fa comunque uscire nel foglio del committente", () => {
    const riga: RigaRapportino = {
      data_lavoro: "2026-12-04", campi_extra: [{ chiave: "m", etichetta: "Mai fuori", tipo: "text", valore: "segreto", stampa: "mai" }],
    };
    const { colonne } = righeEsportazione([riga], { colonne: ["data", "campo:m"], destinatario: "committente" });
    expect(colonne).toEqual(["Data"]);
  });
});
