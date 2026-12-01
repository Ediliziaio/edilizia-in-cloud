import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  componiAvvisoAllegati,
  componiRipristinoAllegati,
  type RigaAllegatiMancanti,
} from "../../../supabase/functions/_shared/allegatiAllarmeTesti.ts";

/**
 * L'allarme «documento partito senza allegato» (30/11/2026).
 *
 * L'email della fattura è andata ai clienti senza il PDF per mesi, e l'abbiamo saputo
 * da loro. Un test sul codice non basta: serviva un controllo su quello che esce
 * davvero. Qui si pretende che, quando scatta, l'avviso dica subito COSA è successo —
 * perché il titolare decide dall'oggetto se aprire l'email dal telefono.
 */
const riga = (p: Partial<RigaAllegatiMancanti> = {}): RigaAllegatiMancanti => ({
  template: "documento_send",
  descrizione: "Documento fiscale creato in Edilizia in Cloud",
  invii: 2,
  ultimo: "2026-11-30T08:38:56.000Z",
  esempio: "Fattura N° 1/242",
  ...p,
});

describe("l'avviso dei documenti senza allegato", () => {
  it("dice il motivo nell'oggetto, non «avviso di sistema»", () => {
    const avviso = componiAvvisoAllegati([riga()]);
    expect(avviso.oggetto).toContain("senza allegato");
    expect(avviso.oggetto).toContain("URGENTE");
  });

  it("conta i documenti, non i tipi", () => {
    const avviso = componiAvvisoAllegati([riga({ invii: 2 }), riga({ template: "invoice_send", invii: 3 })]);
    expect(avviso.oggetto).toContain("5 documenti");
  });

  it("al singolare resta leggibile", () => {
    expect(componiAvvisoAllegati([riga({ invii: 1 })]).oggetto).toContain("un documento è partito");
  });

  it("il promemoria si riconosce dal primo avviso", () => {
    expect(componiAvvisoAllegati([riga()], { avvisoNumero: 3 }).oggetto).toContain("ANCORA");
  });

  it("mostra di quale documento si tratta e quando", () => {
    const avviso = componiAvvisoAllegati([riga()]);
    const testo = avviso.dettagli.map(([voce, valore]) => `${voce} ${valore}`).join("\n");
    expect(testo).toContain("Documento fiscale creato in Edilizia in Cloud");
    expect(testo).toContain("Fattura N° 1/242");
    expect(testo).toMatch(/30\/11/);
  });

  it("dice anche cosa guardare, così chi legge sa dove mettere le mani", () => {
    const testo = componiAvvisoAllegati([riga()]).dettagli.map(([, v]) => v).join(" ");
    expect(testo).toContain("attachments");
    expect(testo).toContain("ops_email_allegato_atteso");
  });

  it("il risolto non si confonde con un allarme", () => {
    const avviso = componiRipristinoAllegati({ azione: "risolto", aperto_il: "2026-11-30T08:00:00.000Z", dettagli: [riga()] });
    expect(avviso.oggetto).toContain("Risolto");
    expect(avviso.oggetto).not.toContain("URGENTE");
  });
});

describe("il controllo nel database", () => {
  const migrazione = readFileSync("supabase/migrations/20290716100000_allarme_documento_senza_allegato.sql", "utf8");

  it("guarda solo le email che devono allegare, e le eccezioni hanno un motivo scritto", () => {
    expect(migrazione).toContain("ops_email_allegato_atteso");
    expect(migrazione).toContain("where a.atteso");
    // Le due che oggi mandano un link invece del file: scritte, col perché.
    expect(migrazione).toContain("odv_invio");
    expect(migrazione).toContain("giornale_dl_invio");
  });

  it("non lo apre due volte: un allarme aperto alla volta", () => {
    expect(migrazione).toContain("ops_allegati_allarme_uno_aperto");
  });

  it("resta chiuso ad anon e authenticated: lo chiama solo il servizio", () => {
    expect(migrazione).toContain("revoke all on function public.ops_allegati_allarme_controlla(integer, integer, boolean) from public, anon, authenticated");
    expect(migrazione).toContain("grant execute on function public.ops_allegati_allarme_controlla(integer, integer, boolean) to service_role");
  });
});

describe("il canarino", () => {
  const index = readFileSync("supabase/functions/ops-canarino/index.ts", "utf8");

  it("conosce il modo «allegati», con prova e anteprima", () => {
    expect(index).toContain('modo === "allegati"');
    expect(index).toContain("provaAvvisoAllegati");
    expect(index).toContain("controllaAllegatiMancanti");
  });
});
