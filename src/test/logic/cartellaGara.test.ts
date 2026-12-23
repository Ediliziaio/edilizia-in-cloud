import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { creaCartella, FileNonScaricati, inOrdine, indice, nomeCartella, nomeNelloZip, sceltaDiPartenza, statoPerGara } from "@/lib/documentiAzienda/cartellaGara";

const carta = (altro = {}) => ({
  titolo: "DURC", ente: "INAIL", numero: "N-1", sede_nome: null as string | null, data_documento: "2026-12-10",
  data_scadenza: "2027-04-09" as string | null, rinnovo_mesi: 4, file_path: "az/uuid-durc.PDF" as string | null, file_name: "durc.PDF", ...altro,
});

describe("cartella per la gara", () => {
  it("il controllo si fa sul giorno della consegna, e il giorno della scadenza vale ancora", () => {
    const stato = (consegna: string, altro = {}) => statoPerGara(carta(altro), consegna, "2026-12-22");
    expect(stato("2026-12-22")).toBe("pronta");
    expect(stato("2027-04-09")).toBe("pronta");
    expect(stato("2027-04-10")).toBe("scade_prima");
    expect(stato("2027-04-10", { data_scadenza: "2026-12-21" })).toBe("scaduta");
    expect(stato("2026-12-22", { data_scadenza: null })).toBe("senza_data");
    expect(stato("2026-12-22", { data_scadenza: null, rinnovo_mesi: null })).toBe("pronta");
    expect(stato("2026-12-22", { data_scadenza: "2020-01-01", file_path: null })).toBe("senza_file");
  });

  it("partono spuntate solo le carte pronte, non le bollette", () => {
    expect(sceltaDiPartenza({ categoria: "appalti_pubblici" }, "pronta")).toBe(true);
    expect(sceltaDiPartenza({ categoria: "sedi_utenze" }, "pronta")).toBe(false);
    expect(sceltaDiPartenza({ categoria: "appalti_pubblici" }, "scade_prima")).toBe(false);
  });

  it("ordina per categoria e poi per titolo", () => {
    const d = [["altro", "A"], ["certificazioni", "Visura"], ["certificazioni", "ISO"]] as const;
    expect(inOrdine(d.map(([categoria, titolo]) => ({ categoria, titolo }))).map((x) => x.titolo)).toEqual(["ISO", "Visura", "A"]);
  });

  it("nomi senza accenti né segni che i portali rifiutano", () => {
    expect(nomeNelloZip(carta(), 1)).toBe("01_DURC_scade_2027-04-09.pdf");
    expect(nomeNelloZip(carta({ titolo: "ISO 9001 — Qualità / ../x", sede_nome: "Magazzino Nord", data_scadenza: null }), 12))
      .toBe("12_ISO_9001_Qualita_x_Magazzino_Nord.pdf");
    expect(nomeNelloZip(carta({ titolo: "ضمان", data_scadenza: null, file_name: "senza", file_path: "az/x" }), 2)).toBe("02_Documento");
    expect(nomeCartella("Comune di Forlì: scuola", "2027-01-10")).toBe("Documenti_Comune_di_Forli_scuola_2027-01-10.zip");
    expect(nomeCartella(" ", "2027-01-10")).toBe("Documenti_2027-01-10.zip");
  });

  it("l'indice elenca quello che c'è dentro", () => {
    const testo = indice([carta(), carta({ titolo: "Statuto", ente: null, numero: null, data_documento: null, data_scadenza: null })], "Scuola");
    expect(testo).toBe([
      "\uFEFFINDICE DEI DOCUMENTI", "Scuola", "",
      "01. DURC", "    INAIL - n. N-1 - del 10/12/2026 - scade il 09/04/2027", "    01_DURC_scade_2027-04-09.pdf",
      "02. Statuto", "    02_Statuto.pdf", "",
    ].join("\r\n"));
  });

  it("due carte con lo stesso nome restano due file, col loro contenuto", async () => {
    const progresso = vi.fn();
    const zip = await creaCartella(
      [carta({ file_path: "a" }), carta({ file_path: "b" })], "", async (p) => new Blob([`file ${p}`]), progresso);
    const letto = await JSZip.loadAsync(await zip.arrayBuffer());
    expect(Object.keys(letto.files).sort()).toEqual(["00_Indice.txt", "01_DURC_scade_2027-04-09.pdf", "02_DURC_scade_2027-04-09.pdf"]);
    expect(await letto.file("02_DURC_scade_2027-04-09.pdf")!.async("string")).toBe("file b");
    expect(progresso).toHaveBeenLastCalledWith(2);
  });

  it("se un file non si scarica o è vuoto, la cartella non esce e dice quali", async () => {
    const scarica = async (p: string) => {
      if (p === "rotto") throw new Error("rete");
      return new Blob([p === "vuoto" ? "" : "x"]);
    };
    const prova = creaCartella([carta(), carta({ titolo: "SOA", file_path: "rotto" }), carta({ titolo: "ISO", file_path: "vuoto" })], "", scarica);
    await expect(prova).rejects.toBeInstanceOf(FileNonScaricati);
    await expect(prova).rejects.toMatchObject({ titoli: expect.arrayContaining(["SOA", "ISO"]) });
  });
});
