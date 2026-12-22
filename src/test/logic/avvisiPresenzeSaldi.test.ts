import { expect, it } from "vitest";
import { avvisiPresenze } from "@/lib/personale/avvisiPresenze";
import type { RigaMensile } from "@/lib/personale/hrMensile";
import { saldoRichiesta } from "@/lib/personale/saldoRichiesta";

const riga = (id: string, celle: Record<string, object>, extra = {}) => ({
  persona: { id, nome: id, cognome: "Rossi", attivo: true, data_assunzione: null, data_cessazione: null, ...extra },
  celle: new Map(Object.entries(celle).map(([g, c]) => [g, { oreCantiere: [] as unknown[], timbrature: [] as unknown[], richieste: [] as unknown[], ...c }])),
}) as unknown as RigaMensile;

it("segnala chi risulta presente mentre la scheda lo dà in malattia, chi manca e le timbrature senza ore", () => {
  const righe = [
    riga("Anna", { "2026-12-03": { giornata: { stato: "presente" } } }),
    riga("Luca", { "2026-12-03": { giornata: { stato: "malattia" } } }),
    riga("Sara", { "2026-12-04": { timbrature: [{}] } }),
    riga("Piero", {}),
    riga("Ugo", {}, { data_assunzione: "2027-01-01" }),
  ];
  const a = (id: string, dal: string, al: string | null) => ({ id, hr_profilo_id: id, tipo: "malattia", data_inizio: dal, data_fine: al });
  const r = avvisiPresenze(righe, [a("Anna", "2026-12-03", null), a("Luca", "2026-12-02", "2026-12-05"), a("Sara", "2026-11-01", null)], "2026-12-01", "2026-12-31", "2026-12-22");
  expect(r.daScheda.map((x) => [x.nome, x.risultaPresente])).toEqual([["Rossi Anna", true], ["Rossi Luca", false]]);
  expect(r.senzaGiornate).toEqual(["Rossi Piero"]);
  expect(r.timbrateSenzaOre).toBe(1);
  expect(avvisiPresenze(righe, [], "2027-01-01", "2027-01-31", "2026-12-22").senzaGiornate).toEqual([]);
});

const persona = { id: "p", ferie_residue: 20, permessi_residui_ore: 6, rol_residuo_ore: 0, ore_giornaliere: 8, giorni_lavorativi: ["Lun", "Mar", "Mer", "Gio", "Ven"] };
const base = { persona, movimenti: [] as never[], contratti: [] as never[], oggi: "2026-12-22", festivita: [{ data: "2026-12-25", ricorrente: true, descrizione: "Natale" }] };
const chiedi = (tipo: "ferie" | "permesso", dal: string, al: string, ore: number | null = null) => ({ tipo, data_inizio: dal, data_fine: al, ore_richieste: ore });

it("saldo in giorni: fine settimana e festività non scalano", () => {
  expect(saldoRichiesta({ ...base, richiesta: chiedi("ferie", "2026-12-23", "2026-12-28") })).toEqual({ unita: "giorni", attuale: 20, consumo: 3, dopo: 17 });
  expect(saldoRichiesta({ ...base, richiesta: chiedi("ferie", "2026-12-23", "2026-12-23", 4) }).consumo).toBe(0.5);
  expect(saldoRichiesta({ ...base, richiesta: chiedi("permesso", "2026-12-23", "2026-12-23") }).dopo).toBe(-2);
  expect(saldoRichiesta({ ...base, richiesta: chiedi("ferie", "2026-12-25", "2026-12-27") }).impedimento).toBe("nessun_giorno");
  expect(saldoRichiesta({ ...base, persona: { ...persona, giorni_lavorativi: [] }, richiesta: chiedi("ferie", "2026-12-23", "2026-12-23") }).impedimento).toBe("calendario");
});

it("saldo in ore: conta le ore del contratto e senza contratto lo dice", () => {
  const movimenti = [{ id: "a", entita_id: "a", revisione: 1, tipo: "movimento", dati: { causale: "ferie", tipo: "saldo_iniziale", stato: "consuntivata", nota: "", origine: null, giorni: [{ data: "2026-01-01", minuti: 2400, orderId: null }] } }] as never;
  const contratti = [{ id: "c", profilo_id: "p", revisione: 1, valido_dal: "2026-01-01", dati: { minutiSettimana: [0, 480, 480, 480, 480, 240, 0], eccezioni: {} } }] as never;
  const richiesta = chiedi("ferie", "2026-12-17", "2026-12-18");
  expect(saldoRichiesta({ ...base, movimenti, contratti, richiesta })).toEqual({ unita: "ore", attuale: 40, consumo: 12, dopo: 28 });
  expect(saldoRichiesta({ ...base, movimenti, richiesta }).impedimento).toBe("contratto");
  expect(saldoRichiesta({ ...base, movimenti, contratti, richiesta: { ...richiesta, ore_richieste: 3 } }).impedimento).toBe("parziale");
});
