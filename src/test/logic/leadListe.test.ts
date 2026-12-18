import { describe, expect, it } from "vitest";
import { abbinaColonne, decodificaTesto, etichettaTag, leggiNotaChiamata, linkRubricaTag, preparaContatti, stessoNumero, telefonoDaCella } from "@/components/admin/outreach/leadListe";
import { leggiFiltriContatti } from "@/lib/marketing/filtriContattiUrl";

describe("abbinaColonne", () => {
  it("«Cognome» non è il nome, anche se viene prima", () => {
    expect(abbinaColonne(["Cognome", "Nome", "Ragione Sociale", "E-mail", "Cellulare", "Città", "Prov.", "P.IVA"])).toEqual({
      last_name: "Cognome", first_name: "Nome", company_name: "Ragione Sociale", email: "E-mail",
      phone: "Cellulare", city: "Città", province: "Prov.", vat_number: "P.IVA",
    });
  });
  it("ogni colonna una volta sola, niente pezzi di parola e niente PEC come email", () => {
    expect(abbinaColonne(["Nome azienda", "Indirizzo PEC mail", "Hotel", "Last name", "First name"])).toEqual({
      company_name: "Nome azienda", last_name: "Last name", first_name: "First name",
    });
    expect(abbinaColonne(["Nome e cognome", "Email referente"])).toEqual({ first_name: "Nome e cognome", email: "Email referente" });
  });
});

describe("preparaContatti", () => {
  const mappa = { first_name: "n", email: "e", phone: "t" };
  const riga = (n: string, e: string, t: string) => ({ n, e, t });
  it("un'email sbagliata o generica non fa perdere il telefono", () => {
    const righe = [riga("A", "info@ditta.it", "333 1112223"), riga("B", "non-email", "0342/510637"), riga("C", "info@altra.it", ""), riga("D", "", "")];
    const con = preparaContatti(righe, mappa, { escludiGenerici: false });
    expect(con.contatti.map((c) => [c.first_name, c.email, c.phone])).toEqual([
      ["A", "info@ditta.it", "+393331112223"], ["B", null, "+390342510637"], ["C", "info@altra.it", null],
    ]);
    expect(con).toMatchObject({ senzaRecapito: 1, emailScartate: 1, generici: 2 });
    const senza = preparaContatti(righe, mappa, { escludiGenerici: true });
    expect(senza.contatti.map((c) => [c.first_name, c.email])).toEqual([["A", null], ["B", null]]);
    expect(senza.senzaRecapito).toBe(2);
  });
  it("doppioni e recapiti in conflitto restano fuori", () => {
    const r = preparaContatti([
      riga("A", "a@x.it", "3331112223"), riga("A", "a@x.it", "3331112223"),
      riga("B", "b@x.it", "3334445556"), riga("B2", "b@x.it", "3337778889"),
    ], mappa, { escludiGenerici: false });
    expect(r).toMatchObject({ doppi: 1, conflitti: 2 });
    expect(r.contatti).toHaveLength(1);
  });
});

it("legge barre, due numeri in una cella e gli accenti di Excel", () => {
  expect(telefonoDaCella("333/1112223")).toBe("393331112223");
  expect(telefonoDaCella("0342 510637 - 333 1234567")).toBe("390342510637");
  expect(telefonoDaCella("da chiedere")).toBeNull();
  expect(decodificaTesto(new Uint8Array([0x43, 0x69, 0x74, 0x74, 0xe0]).buffer)).toBe("Città");
});

describe("leggiNotaChiamata", () => {
  it("tipo, parole della persona e il cellulare che ha scritto", () => {
    expect(leggiNotaChiamata('Ha risposto INTERESSATO via email (a@b.it): "Il mio numero è 333/1112223 Mario Da: Mario Rossi <info@x.it> Data: giove"'))
      .toEqual({ tipo: "interessato", testo: "Il mio numero è 333/1112223 Mario", cellulare: "+393331112223" });
    expect(leggiNotaChiamata('Ha fatto una DOMANDA via email (a@b.it): "Come funziona? Il dom 20 set 2026, 08:18 Francesco <f@x.it> ha scritto:"'))
      .toEqual({ tipo: "domanda", testo: "Come funziona?", cellulare: null });
  });
  it("toglie la citazione anche quando la nota è tagliata a metà", () => {
    const testo = (t: string) => leggiNotaChiamata(`Ha risposto INTERESSATO via email (a@b.it): "${t}"`).testo;
    expect(testo("Saluti Nicola Il giorno mar 29 set 2026 alle ore 14:28 Edoardo Be")).toBe("Saluti Nicola");
    expect(testo("cell 348 5216610 Da: Filippo Mancini <filippo@x.me> In")).toBe("cell 348 5216610");
    expect(testo("Il giorno giusto è lunedì")).toBe("Il giorno giusto è lunedì");
  });
  it("una partita IVA non è un telefono; la nota aggiunta dopo non entra nel testo", () => {
    expect(leggiNotaChiamata('Ha risposto INTERESSATO via email (a@b.it): "P.iva 34535490272" — recuperata il 24/09.'))
      .toEqual({ tipo: "interessato", testo: "P.iva 34535490272", cellulare: null });
    expect(leggiNotaChiamata('Aveva risposto «più avanti»: ricontattare (a@b.it): "Tra qualche mese"')).toMatchObject({ tipo: "richiamo", testo: "Tra qualche mese" });
    expect(leggiNotaChiamata("Chiamare per il preventivo")).toEqual({ tipo: "altro", testo: "Chiamare per il preventivo", cellulare: null });
    expect(leggiNotaChiamata(null).testo).toBe("");
  });
  it("riconosce lo stesso numero scritto in due modi", () => {
    expect(stessoNumero("+393334445556", "3334445556")).toBe(true);
    expect(stessoNumero("+393331112223", "+393335556667")).toBe(false);
    expect(stessoNumero("+393331112223", null)).toBe(false);
  });
});

it("i tag di servizio si leggono, e il link apre Contatti col filtro che Contatti capisce", () => {
  expect(etichettaTag("dip:0-9")).toBe("Dipendenti 0-9");
  expect(etichettaTag("fatt:1-2M")).toBe("Fatturato 1-2 Mln €");
  expect(etichettaTag("impianti_ristrutturazione")).toBe("Impianti ristrutturazione");
  const filtri = new URL(linkRubricaTag("dip:0-9"), "https://x.it").searchParams.get("filtri") ?? "";
  expect(leggiFiltriContatti(filtri).groups[0].rules[0]).toMatchObject({ field: "tags", operator: "is", value: "dip:0-9" });
});
