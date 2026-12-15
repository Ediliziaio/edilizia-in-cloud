import { describe, it, expect } from "vitest";
import { parseCsv, findMissingRequiredColumns } from "@/lib/catalogo/listinoParser";

/**
 * GUARD M-H (audit listino): se una colonna OBBLIGATORIA manca proprio
 * dall'intestazione del file, il parser deve lanciare — non importare
 * righe con il campo a null in silenzio (record monchi nel catalogo).
 */
describe("listinoParser — colonne obbligatorie nell'header", () => {
  it("parsa un CSV con tutte le colonne obbligatorie (product)", () => {
    const csv = "Codice *,Descrizione *,Prezzo Base\nA1,Finestra 100x100,120,50";
    const rows = parseCsv(csv, { objectType: "product" });
    expect(rows).toHaveLength(1);
    expect(rows[0].normalized.code).toBe("A1");
    expect(rows[0].normalized.name).toBe("Finestra 100x100");
    expect(rows[0].errors).toHaveLength(0);
  });

  it("lancia se manca 'Codice' per objectType=product", () => {
    const csv = "Descrizione *,Prezzo Base\nFinestra 100x100,120";
    expect(() => parseCsv(csv, { objectType: "product" })).toThrow(/Codice/);
  });

  it("accetta il vecchio modello articoli nel Listino senza perdere il nome", () => {
    const csv = "Codice,Descrizione\nFAM1,Serramenti PVC";
    const [riga] = parseCsv(csv, { objectType: "family" });
    expect(riga.normalized.name).toBe('Serramenti PVC');
    expect(riga.errors).toEqual([]);
  });
  it('non accetta un vecchio articolo senza descrizione', () => {
    expect(parseCsv('Codice,Descrizione\nA1,', { objectType:'family' })[0].errors).not.toEqual([]);
  });
  it('legge acquisto e vendita separati anche nel vecchio modello', () => {
    const [r] = parseCsv('Codice;Descrizione;Costo;Prezzo Base;Prezzo Listino;UM;IVA %\nA1;Collante;39,935;60;65;pz;22', {objectType:'family'});
    expect(r.normalized).toMatchObject({name:'Collante',cost:39.935,base_price:60,list_price:65,unit:'pz',vat_rate:22});
    expect(r.errors).toEqual([]);
  });

  it("lancia se manca 'Nome' per objectType=tariffa", () => {
    const csv = "Codice,Costo Orario\nOP1,28";
    expect(() => parseCsv(csv, { objectType: "tariffa" })).toThrow(/Nome/);
  });

  it("riconosce header con suffisso * e parentesi (normalizzazione headerKey)", () => {
    // "Valida Dal (AAAA-MM-GG)" mappa via label con parentesi strip
    const headers = ["Nome *", "Valida Dal (AAAA-MM-GG)"];
    expect(findMissingRequiredColumns(headers, { objectType: "tariffa" })).toEqual([]);
  });

  it("riconosce header per key oltre che per label", () => {
    // header "code"/"name" = key diretta, non label
    const headers = ["code", "name"];
    expect(findMissingRequiredColumns(headers, { objectType: "product" })).toEqual([]);
  });

  it("elenca TUTTE le obbligatorie mancanti, non solo la prima", () => {
    const missing = findMissingRequiredColumns(["Categoria"], { objectType: "product" });
    expect(missing).toEqual(["Codice", "Descrizione"]);
  });
});

describe("Prodotti del listino", () => {
  it("blocca prezzi ambigui", () => {
    expect(() => parseCsv("Nome Famiglia,Prezzo\nPietra,54", {objectType:"family"})).toThrow(/ambigua/);
  });
  it("segnala entrambe le unità omonime, anche oltre la riga 200", () => {
    const file = ["Nome Famiglia,Codice", ...Array.from({length:231}, (_,i)=> "Voce"+i+",P"+i), "Pietra,MC", "pietra,TN"];
    const rows = parseCsv(file.join("\n"), {objectType:"family"});
    expect(rows.filter(r=>r.errors.length).map(r=>r.rowIndex)).toEqual([233,234]);
    expect(rows[231].errors.join()).toContain("234");
  });
});
