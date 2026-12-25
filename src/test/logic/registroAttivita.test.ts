import { describe, expect, it } from "vitest";
import { campiCambiati, inizioOra, nomeOggetto, paroleRegistro, puntiAndamento, righeRegistro, serieRegistro, titoloOperazione, type Evento } from "@/lib/attivita/registro";
import { TABELLE_LOG } from "@/lib/users/logAttivitaUtente";
import ro from "@/lib/campo/lingua/dizionari/ro?dizionario";
import sq from "@/lib/campo/lingua/dizionari/sq?dizionario";
import arMA from "@/lib/campo/lingua/dizionari/arMA?dizionario";
import arEG from "@/lib/campo/lingua/dizionari/arEG?dizionario";
import de from "@/lib/campo/lingua/dizionari/de?dizionario";
import fr from "@/lib/campo/lingua/dizionari/fr?dizionario";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";
import es from "@/lib/campo/lingua/dizionari/es?dizionario";

const DIZIONARI = { ro, sq, arMA, arEG, de, fr, en, es };

const evento = (e: Partial<Evento>): Evento => ({
  id: Math.random().toString(), created_at: "2026-10-12T10:00:00Z", user_id: "a", persona: "Anna", tabella: "task_comments", azione: "insert",
  area: "attivita", etichetta: "Bagno Rossi", record_id: null, campi: [], ...e,
});
const conta = (chiave: string, creazioni: number, modifiche = 0) => ({ chiave, creazioni, modifiche, eliminazioni: 0 });

describe("andamento", () => {
  it("un giorno solo: ore dalle 7 alle 19, di più se si è lavorato prima o dopo", () => {
    expect(puntiAndamento([conta("10", 1)], "2026-10-12", "2026-10-12").map(p => p.chiave)).toEqual(
      ["07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19"]);
    const punti = puntiAndamento([conta("06", 1), conta("20", 2)], "2026-10-12", "2026-10-12");
    expect(punti[0].chiave).toBe("06");
    expect(punti.at(-1)?.chiave).toBe("20");
    expect(punti).toHaveLength(15);
  });
  it("riunisce in settimane e mesi senza perdere operazioni", () => {
    const dati = [conta("2026-07-15", 4), conta("2026-10-12", 0, 6)];
    // 90 giorni: settimane; un anno: mesi, con il primo e l'ultimo a metà.
    for (const [da, quante] of [["2026-07-15", 13], ["2025-10-13", 13]] as const) {
      const punti = puntiAndamento(dati, da, "2026-10-12");
      expect(punti, da).toHaveLength(quante);
      expect(punti.reduce((n, p) => n + p.creazioni + p.modifiche, 0), da).toBe(10);
      expect([punti[0].da, punti.at(-1)?.a]).toEqual([da, "2026-10-12"]);
    }
  });
  it("l'ora scelta comincia dopo tutte le ore successive", () => {
    const dati = [conta("09", 5), conta("10", 2, 1), conta("15", 7)];
    expect(inizioOra(dati, "10")).toEqual({ salta: 7, quante: 3 });
    expect(inizioOra(dati, "11")).toEqual({ salta: 7, quante: 0 });
  });
});

describe("righe", () => {
  it("riunisce solo operazioni vicine, uguali, della stessa persona e sullo stesso oggetto", () => {
    const righe = righeRegistro([
      evento({ created_at: "2026-10-12T10:05:00Z" }), evento({ created_at: "2026-10-12T10:00:00Z", volte: 2 }),
      evento({ user_id: "b" }), evento({}), evento({ etichetta: "Altro" }), evento({ azione: "delete" }),
    ]);
    expect(righe.map(r => r.volte ?? 1)).toEqual([3, 1, 1, 1, 1]);
    expect([righe[0].ora, righe[0].dalle]).toEqual(["12:05", "12:00"]);
  });
  it("non riunisce oggetti senza nome né giorni diversi", () => {
    expect(righeRegistro([evento({ etichetta: null }), evento({ etichetta: null })])).toHaveLength(2);
    expect(righeRegistro([evento({}), evento({ created_at: "2026-10-11T10:00:00Z" })])).toHaveLength(2);
  });
  it("dice cosa è cambiato in parole, una volta sola", () => {
    expect(campiCambiati({ campi: ["city", "address", "status", "colonna_mai_vista"] })).toEqual(["Indirizzo", "Stato"]);
  });
  it("un codice non è un nome", () => {
    expect(nomeOggetto({ etichetta: "Attività · 1a2b3c4d" })).toBe("");
    expect(nomeOggetto({ etichetta: " Attività · bagno " })).toBe("Attività · bagno");
  });
});

it("il titolo si declina in italiano e si compone nelle altre lingue", () => {
  const inglese = (x: string) => en[x] ?? x;
  expect(titoloOperazione(x => x, true, { tabella: "orders", azione: "update" })).toBe("Commessa modificata");
  expect(titoloOperazione(inglese, false, { tabella: "orders", azione: "update" })).toBe(en["Commessa"] + " · " + en["Modifica"]);
});

it("ogni parola presa da un elenco esiste in tutte le lingue", () => {
  const fonti = ["tasks", "tickets", "task_projects", "task_comments", "task_checklist_items", "task_attachments", "marketing_contacts", "marketing_opportunities",
    "quotes", "appointments", "orders", "order_work_phases", "campo_rapportini", "giornale_lavori", "sal_records", "site_deliveries", "note_cantiere", "suppliers",
    "purchase_orders", "ddt_ricezione", "goods_receipts", "warehouse_movements", "warehouse_stock", "invoices", "invoice_payments", "fatture_ricevute", "documenti_fiscali", "scadenze"];
  const parole = [...paroleRegistro, ...serieRegistro.flatMap(s => [s.nome, s.singolare]), ...fonti.map(f => TABELLE_LOG[f]?.nome ?? "manca " + f)];
  const mancanti = Object.entries(DIZIONARI).flatMap(([lingua, d]) => parole.filter(p => !d[p]).map(p => lingua + ": " + p));
  expect(mancanti).toEqual([]);
});
