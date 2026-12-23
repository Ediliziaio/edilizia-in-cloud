// La frase della riga «Registrazione automatica» in Impostazioni → Automazioni, e il registro
// degli automatismi che la contiene. Niente render: solo le funzioni pure e l'elenco.
import { describe, expect, it } from "vitest";
import { testoUltimaRegistrazione, type AnteprimaRegistrazione } from "@/hooks/useRegistrazioneAutomatica";
import { AUTOMATISMI } from "@/components/settings/automazioni/registroAutomatismi";
import { NOME_FLUSSO } from "@/components/acquisti/MisuraAcquisti";
import { etichettaRegola } from "@/lib/acquisti/verificaCollegamenti";

const anteprima = (guardate: number, passerebbero: number): AnteprimaRegistrazione => ({
  interruttore_acceso: false, guardate, passerebbero, importo_passerebbero: 0,
  restano_a_mano: guardate - passerebbero, non_guardate: 0, motivi_no: [], esempi_certe: [],
});

describe("la riga nelle impostazioni", () => {
  it("spenta, con fatture che passerebbero: lo dice e chiama a guardare", () => {
    const e = testoUltimaRegistrazione(false, anteprima(78, 38), null);
    expect(e?.testo).toBe("38 delle 78 fatture da registrare passerebbero il controllo");
    expect(e?.tono).toBe("attenzione");
  });

  it("spenta, nessuna che passerebbe: manda ai motivi, senza allarmare", () => {
    const e = testoUltimaRegistrazione(false, anteprima(78, 0), null);
    expect(e?.testo).toContain("Nessuna delle 78 fatture");
    expect(e?.tono).toBe("neutro");
  });

  it("spenta e niente da registrare", () => {
    expect(testoUltimaRegistrazione(false, anteprima(0, 0), null)?.testo).toBe("Non ci sono fatture da registrare");
  });

  it("spenta e anteprima non leggibile: nessun esito inventato", () => {
    expect(testoUltimaRegistrazione(false, null, null)).toBeNull();
  });

  it("accesa, con l'ultima fatta da sola", () => {
    const e = testoUltimaRegistrazione(true, null, { updated_at: "2026-11-30T10:00:00Z", stato: "collegato" });
    expect(e).toMatchObject({ quando: "2026-11-30T10:00:00Z", testo: "Ultima fattura registrata da sola", tono: "ok" });
  });

  it("accesa, ma l'ultima l'ha disfatta una persona: non è una buona notizia, non è un errore", () => {
    const e = testoUltimaRegistrazione(true, null, { updated_at: "2026-11-30T10:00:00Z", stato: "annullato" });
    expect(e?.testo).toContain("disfatta da una persona");
    expect(e?.tono).toBe("neutro");
  });

  it("accesa e nessuna ancora registrata", () => {
    expect(testoUltimaRegistrazione(true, null, null)?.testo).toContain("nessuna fattura registrata da sola");
  });
});

describe("il registro degli automatismi", () => {
  it("la registrazione delle fatture c'è, in cima, con tutti i testi", () => {
    const a = AUTOMATISMI.find((x) => x.id === "registrazione-fatture-ricevute");
    expect(a).toBeDefined();
    expect(AUTOMATISMI[0].id).toBe("registrazione-fatture-ricevute");
    expect(a?.cosaFa).toContain("partita IVA");
    expect(a?.daSpento).toContain("anteprima");
    expect(a?.Azione).toBeDefined();
  });

  it("non segue l'interruttore comune dei collegamenti: ha il suo", () => {
    const registrazione = AUTOMATISMI.find((x) => x.id === "registrazione-fatture-ricevute");
    const collegamento = AUTOMATISMI.find((x) => x.id === "collegamento-documenti");
    expect(registrazione?.useStato).not.toBe(collegamento?.useStato);
  });

  it("ogni riga ha id unico e tutti i testi", () => {
    const ids = AUTOMATISMI.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of AUTOMATISMI) {
      expect(a.id).toMatch(/^[a-z0-9-]+$/);
      expect(a.area.length).toBeGreaterThan(2);
      expect(a.titolo.length).toBeGreaterThan(5);
      expect(a.cosaFa.length).toBeGreaterThan(20);
      expect(a.daSpento.length).toBeGreaterThan(20);
    }
  });
});

describe("i nomi dei flussi nella misura", () => {
  it("ogni flusso che la misura SQL guarda ha un nome da cantiere", () => {
    // Lo stesso elenco del filtro in acquisti_misura: se lì si aggiunge un flusso, va nominato qui.
    for (const f of ["fattura_classifica", "fattura_riconcilia_righe", "ddt_lettura",
                     "bolletta_lettura", "generale_da_documenti", "listino_abbina_voci"]) {
      expect(NOME_FLUSSO[f], f).toBeTruthy();
    }
  });
});

describe("il nome della regola nella misura", () => {
  it("«registrazione_automatica» ha un nome leggibile, non il codice", () => {
    expect(etichettaRegola("registrazione_automatica")).toContain("registrata da sola");
  });
});
