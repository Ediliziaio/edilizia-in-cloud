import { describe, expect, it } from "vitest";
import { COLONNE } from "@/components/attivita/colonneAttivita";
import { pilloleQuando } from "@/components/attivita/pilloleQuando";
import { conteggiQuando, filterDashboardTasks, ordinaAttivita, type DashboardTask } from "@/lib/attivita/dashboardTasks";
import { cosaFare, FRASI_ECCEZIONI, giorniDiRitardo, motiviInBreve, ordinaEccezioni } from "@/lib/operazioni/eccezioni";
import type { EccezioneOperativa } from "@/lib/operazioni/operazioni";
import { DEFAULT_TASK_STATUS_DEFINITIONS as stati } from "@/lib/taskStatuses";

const oggi = new Date(2026, 11, 25, 12);
const attivita = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id, status: "da_fare", priority: "normale", due_date: null, ...extra }) as unknown as DashboardTask;
const righe = [
  attivita("scaduta", { due_date: "2026-12-20", priority: "bassa", assignee: { first_name: "Bruno", last_name: "Neri" } }),
  attivita("oggi", { due_date: "2026-12-25", priority: "urgente", assignee: { first_name: "Anna", last_name: "Rossi" } }),
  attivita("senza"),
  attivita("chiusa", { status: "completata", due_date: "2026-12-01", completed_at: "2026-12-02" }),
];
const t = (testo: string, valori: Record<string, string | number> = {}) => testo.replace(/\{(\w+)\}/g, (_, k) => String(valori[k]));
const ecc = (extra: Record<string, unknown>) => ({ id: "x", tipo: "ddt", titolo: "x", dati: {}, ...extra }) as unknown as EccezioneOperativa;

describe("Le pillole contano quello che poi si vede", () => {
  it("ogni numero è quante righe mostra il suo filtro", () => {
    const conta = conteggiQuando(righe, oggi, stati);
    for (const chiave of ["oggi", "scadute", "settimana", "senza-data", "completate"] as const)
      expect(conta[chiave], chiave).toBe(filterDashboardTasks(righe, chiave, oggi, "", null, stati).length);
    expect(conta.tutte).toBe(3);
    expect(conta.completate).toBe(1);
  });
  it("si ordina per responsabile e per priorità, nei due versi", () => {
    const nomi = (ordine: string) => ordinaAttivita(righe.slice(0, 2), ordine, stati).map(r => r.id);
    expect(nomi("person")).toEqual(["oggi", "scaduta"]);
    expect(nomi("-person")).toEqual(["scaduta", "oggi"]);
    expect(nomi("prio")).toEqual([...nomi("-prio")].reverse());
  });
});

describe("Eccezioni: motivo e passo da fare in parole semplici", () => {
  it("le bolle poche si nominano, tante si contano", () => {
    const bolle = (n: number) => ecc({ dati: { ddt: Array.from({ length: n }, (_, i) => ({ numero: String(i + 1), candidati: i })) } });
    expect(motiviInBreve(bolle(3), t)).toEqual(["Bolla 3 · più bolle possibili", "Bolla 1 · da reperire", "Bolla 2 · da collegare"]);
    expect(motiviInBreve(ecc({ dati: { ddt: Array.from({ length: 9 }, () => ({ candidati: 0 })) } }), t)).toEqual(["9 bolle citate in fattura ancora da caricare o collegare"]);
    expect(cosaFare(bolle(1))).toBe("Carica la bolla o collegala");
    expect(cosaFare(ecc({ dati: { ddt: [{ numero: "1", candidati: 2 }] } }))).toBe("Scegli la bolla giusta");
  });
  it("dieci righe con lo stesso problema sono un motivo solo; un tipo mai visto non resta muto", () => {
    const e = ecc({ tipo: "pagamento", dati: { problemi: [{ tipo: "prezzo" }, { tipo: "prezzo" }, { tipo: "novita" }] } });
    expect(motiviInBreve(e, t)).toEqual(["Il prezzo in fattura è diverso dall’ordine", "Controlla i riferimenti del documento"]);
    expect(cosaFare(e)).toBe("Controlla e conferma prima di pagare");
  });
  it("un materiale senza ordini si ordina, con ordini si sollecita", () => {
    const m = (ordini: unknown[]) => ecc({ tipo: "cantiere", dati: { mancante: 2, unita: "pz", serve: "2026-12-30", ordini } });
    expect(cosaFare(m([]))).toBe("Ordina il materiale");
    expect(cosaFare(m([{}]))).toBe("Sollecita il fornitore");
  });
  it("il ritardo non è mai negativo e chi non ha il valore va in fondo nei due versi", () => {
    expect(giorniDiRitardo("2026-12-20", "2026-12-25")).toBe(5);
    expect(giorniDiRitardo("2026-12-28", "2026-12-25")).toBe(0);
    expect(giorniDiRitardo(null, "2026-12-25")).toBe(0);
    const importi: Record<string, number | null> = { a: 1000, b: null, c: 90 };
    const ordina = (o: string) => ordinaEccezioni(["a", "b", "c"].map(id => ecc({ id })), o, { fornitore: () => "", importo: e => importi[e.id] }).map(e => e.id);
    expect(ordina("importo")).toEqual(["c", "a", "b"]);
    expect(ordina("-importo")).toEqual(["a", "c", "b"]);
    expect(ordina("")).toEqual(["a", "b", "c"]);
  });
});

// Queste passano da una variabile: il controllo generale legge solo t("…") e non le vede.
it.each(["ro", "sq", "arMA", "arEG", "de", "fr", "en", "es"])("le frasi passate per variabile esistono in %s", async lingua => {
  const { default: dizionario } = await import(`../../lib/campo/lingua/dizionari/${lingua}.ts`);
  const frasi = [...FRASI_ECCEZIONI, ...Object.values(COLONNE).map(c => c.nome), ...pilloleQuando().map(p => p.etichetta),
    "Aperte", "Scadute", "Chiuse", "In carico a me", "Da assegnare", "Da sistemare", "Motivo", "Cosa fare", "Ritardo", "Importo", "Data documento", "Tipo", "Azioni",
    "Bolle mancanti", "Fatture che non tornano", "Materiali in ritardo", "Le mie", "Team", "Progetti", "Quello che tocca a te e alle tue aree.",
    "Il lavoro di tutta la squadra, di chiunque sia.", "Le stesse attività, divise per commessa o progetto.", "Fatture, bolle e materiali bloccati, da sistemare.",
    "Cerca documento, fornitore o persona", "Per scadenza", "Per responsabile", "{n} giorno", "{n} giorni", "Le mie attività", "Attività del team"];
  expect(frasi.filter(f => !dizionario[f])).toEqual([]);
});
