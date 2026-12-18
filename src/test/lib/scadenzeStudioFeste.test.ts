/**
 * Scadenzario dello studio dopo la revisione del 18/12/2026: le feste nazionali spostano le date, la chiave è il
 * periodo (non la data), le voci scritte e aperte non spariscono dopo 45 giorni, il tetto 54000 si spiega e gli
 * elenchi oltre le 1000 righe si leggono per intero.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { calendarioFiscale, feriale, festivo } from "@/lib/commercialista/quadroStudio";
import { unisciScadenze, type RigaScadenza } from "@/lib/commercialista/scadenzarioStudio";
import { erroreStudio } from "@/lib/commercialista/erroreStudio";
import type { ClienteStudio } from "@/lib/commercialista/clientiStudio";

const finto = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc } }));

const cliente = (c: Partial<ClienteStudio> = {}): ClienteStudio => ({ company_id: "a", nome: "Impresa", piva: null, citta: null, responsabile: null, nota: null, iva_periodicita: "mensile", iva_regime: "ordinario", ...c });
const riga = (r: Partial<RigaScadenza>): RigaScadenza => ({ origine: "studio", id: "s", company_id: "a", chiave: null, titolo: "T", scadenza: "2026-12-16", stato: "da_fare", assegnata_a: null, nota: null, importo: null, chiusa_da: null, chiusa_il: null, ...r });

describe("giorni lavorativi", () => {
  it("le feste nazionali e il lunedì dell'Angelo spostano la scadenza al primo giorno lavorativo", () => {
    expect(feriale(2025, 3, 21)).toBe("2025-04-22"); // lunedì dell'Angelo 2025
    expect(feriale(2026, 3, 6)).toBe("2026-04-07"); // lunedì dell'Angelo 2026
    expect(feriale(2027, 2, 29)).toBe("2027-03-30"); // lunedì dell'Angelo 2027
    expect(feriale(2026, 3, 25)).toBe("2026-04-27"); // 25 aprile di sabato, poi domenica
    expect(feriale(2027, 0, 1)).toBe("2027-01-04"); // capodanno di venerdì, poi il fine settimana
    expect(feriale(2026, 11, 25)).toBe("2026-12-28"); // Natale e Santo Stefano, poi domenica
    expect(feriale(2026, 5, 2)).toBe("2026-06-03"); // festa della Repubblica
    expect(feriale(2026, 3, 16)).toBe("2026-04-16"); // giovedì qualunque
    expect([festivo(new Date(2026, 7, 15)), festivo(new Date(2026, 11, 8)), festivo(new Date(2026, 3, 5)), festivo(new Date(2026, 3, 8))]).toEqual([true, true, false, false]);
  });
  it("il calendario porta la data spostata e il periodo a cui si riferisce", () => {
    // L'IVA di dicembre 2026 scade il 16/01/2027, un sabato: si versa lunedì 18.
    expect(calendarioFiscale("mensile", "ordinario", "2027-01-01", "2027-01-31").map((s) => `${s.data} ${s.titolo} ${s.periodo}`)).toEqual(["2027-01-18 IVA di dicembre 2026-12"]);
  });
});

describe("chiave sul periodo", () => {
  it("due adempimenti nella stessa data restano due voci", () => {
    const v = calendarioFiscale("trimestrale", "ordinario", "2026-01-01", "2026-12-31").map((s) => `${s.tipo}:${s.periodo}`);
    expect(new Set(v).size).toBe(v.length);
    expect(v).toEqual(expect.arrayContaining(["iva:2025-annuale", "lipe:2025-T4", "iva:2026-T1", "lipe:2026-T1", "iva:2026-acconto"]));
  });
  it("una riga salvata con la chiave di prima (sulla data) si posa ancora sulla sua voce", () => {
    const v = unisciScadenze([cliente()], [riga({ id: "s1", chiave: "iva:2026-12-16", stato: "fatto" })], "2026-12-10", "2026-12-20");
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ id: "s1", chiave: "iva:2026-11", stato: "fatto", superata: false });
  });
});

describe("ciò che è scritto e aperto non sparisce dopo 45 giorni", () => {
  const dal = "2026-11-01", al = "2026-12-31", vistaDal = "2025-12-18";
  it("un F24 non pagato e un'attività aperta di sei mesi fa restano; le date calcolate e mai toccate no; le chiuse no", () => {
    const righe = [
      riga({ origine: "azienda", id: null, chiave: "f24:2026-06-16", titolo: "F24: ritenute", scadenza: "2026-06-16", importo: 120 }),
      riga({ id: "vecchia", chiave: null, titolo: "Chiedere i contratti", scadenza: "2026-05-10" }),
      riga({ id: "chiusa", chiave: null, titolo: "Fatta", scadenza: "2026-05-11", stato: "fatto" }),
      riga({ id: "iva-giugno", chiave: "iva:2026-06", titolo: "IVA di giugno", scadenza: "2026-07-16", stato: "in_corso" }),
    ];
    const v = unisciScadenze([cliente()], righe, dal, al, vistaDal);
    const vecchie = v.filter((x) => x.scadenza < dal).map((x) => x.titolo);
    expect(vecchie.sort()).toEqual(["Chiedere i contratti", "F24: ritenute", "IVA di giugno"]);
    expect(v.find((x) => x.titolo === "IVA di giugno")).toMatchObject({ superata: false, stato: "in_corso" });
    // Senza vistaDal tutto torna come prima: solo dal `dal` in avanti.
    expect(unisciScadenze([cliente()], righe, dal, al).every((x) => x.scadenza >= dal)).toBe(true);
  });
});

describe("errori e letture lunghe", () => {
  it("il tetto giornaliero (54000) si spiega con la frase del database", () => {
    expect(erroreStudio({ code: "54000", message: "Oggi lo studio ha già mandato 20 richieste: riprova domani." })).toBe("Oggi lo studio ha già mandato 20 richieste: riprova domani.");
    expect(erroreStudio({ code: "54000", message: "stack depth limit exceeded" })).toBe("Hai raggiunto il limite per oggi: riprova domani.");
  });

  beforeEach(() => finto.rpc.mockReset());
  it("oltre le 1000 righe si legge pagina per pagina, finché una pagina non è più corta", async () => {
    const { leggiTutte, PAGINA_STUDIO } = await import("@/hooks/accountant/useAreaStudio");
    const pagine: Array<[number, number]> = [];
    finto.rpc.mockImplementation(() => ({
      range: async (da: number, a: number) => {
        pagine.push([da, a]);
        const n = da === 0 ? PAGINA_STUDIO : da === PAGINA_STUDIO ? PAGINA_STUDIO : 7;
        return { data: Array.from({ length: n }, (_, i) => ({ i: da + i })), error: null as unknown };
      },
    }));
    const righe = await leggiTutte<{ i: number }>("studio_scadenze", { p_studio: "x" });
    expect(righe).toHaveLength(2 * PAGINA_STUDIO + 7);
    expect(pagine).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  }, 30_000); // il primo import del gancio carica mezza applicazione
});
