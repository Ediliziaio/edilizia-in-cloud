import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PannelloPresenze } from "@/pages/azienda/personale/tabs/PannelloPresenze";
import { attesiOggi, chiTimbraDiSolito, type DatiOggi, type PersonaOggi } from "@/lib/personale/attesiOggi";

const scheda = (id: string, extra = {}) => ({ id, nome: id, cognome: "X", colore_avatar: "#0EA5E9", mansione: "Operaio", reparto: "Cantiere", telefono: "333 12 34", attivo: true, tipo_contratto: "indeterminato",
  data_assunzione: "2020-01-01", data_cessazione: null, ore_giornaliere: 8, giorni_lavorativi: ["Lun", "Mar", "Mer", "Gio", "Ven"], orario_inizio: "08:00:00", ferie_residue: 0, permessi_residui_ore: 0, rol_residuo_ore: 0, ...extra }) as unknown as DatiOggi["profili"][number];
const base: DatiOggi = { oggi: "2026-12-22", adesso: "09:00", profili: [], live: [], richieste: [], assenze: [], giornate: [], festivita: [], timbranti: new Set(["a", "b"]) };
const gruppo = (d: Partial<DatiOggi>) => { const [p] = attesiOggi({ ...base, profili: [scheda("a")], ...d }); return `${p.gruppo}${p.nota ? ` ${p.nota}` : ""}${p.ora ? ` ${p.ora}` : ""}`; };
const richiesta = (tipo: string, stato = "approvata") => [{ profilo_id: "a", tipo, stato, data_inizio: "2026-12-21", data_fine: "2026-12-23", ore_richieste: null }] as unknown as DatiOggi["richieste"];

describe("chi è atteso oggi", () => {
  it("manca solo chi di solito timbra, doveva essere entrato e non ha un motivo", () => {
    expect(gruppo({})).toBe("manca 08:00");
    expect(gruppo({ adesso: "08:14" })).toBe("piu_tardi 08:00");
    expect(gruppo({ adesso: "08:15" })).toBe("manca 08:00");
    expect(gruppo({ profili: [scheda("a", { orario_inizio: "14:00:00" })] })).toBe("piu_tardi 14:00");
    expect(gruppo({ timbranti: new Set() })).toBe("non_timbra 08:00");
    expect(gruppo({ profili: [scheda("a", { timbra_dall_app: false })] })).toBe("non_timbra 08:00");
    expect(gruppo({ profili: [scheda("a", { orario_inizio: null })] })).toBe("senza_orario Ora di inizio non scritta");
    expect(gruppo({ profili: [scheda("a", { giorni_lavorativi: [] })] })).toMatch(/^senza_orario/);
    expect(gruppo({ profili: [scheda("a", { tipo_contratto: "partita_iva" })] })).toMatch(/^senza_orario/);
  });
  it("la timbratura vince su tutto; assenze, riposi e feste non sono «manca»", () => {
    expect(gruppo({ live: [{ id: "a", last_tipo: "entrata", last_ora: "07:55" }], richieste: richiesta("ferie") })).toBe("in_azienda 07:55");
    expect(gruppo({ richieste: richiesta("ferie") })).toBe("assente Ferie");
    expect(gruppo({ richieste: richiesta("trasferta") })).toBe("altrove Trasferta");
    // Uno straordinario approvato o ferie non ancora approvate non giustificano nessuno.
    expect(gruppo({ richieste: richiesta("straordinario") })).toBe("manca 08:00");
    expect(gruppo({ richieste: richiesta("ferie", "in_attesa") })).toBe("manca 08:00");
    expect(gruppo({ assenze: [{ id: "1", hr_profilo_id: "a", tipo: "malattia", data_inizio: "2026-12-20", data_fine: null }] })).toBe("assente Malattia");
    expect(gruppo({ giornate: [{ profilo_id: "a", stato: "presente" }] })).toBe("non_timbra Presenza già registrata");
    expect(gruppo({ oggi: "2026-12-20" })).toBe("riposo Giorno di riposo");
    expect(gruppo({ oggi: "2026-12-25", festivita: [{ data: "2020-12-25", ricorrente: true, descrizione: "Natale" }] })).toBe("riposo Natale");
    expect(gruppo({ profili: [scheda("a", { data_assunzione: "2027-01-10" })] })).toBe("riposo Non ancora in servizio");
    expect(attesiOggi({ ...base, profili: [scheda("a", { attivo: false })] })).toEqual([]);
  });
  it("timbra di solito chi l'ha fatto in almeno tre giorni diversi prima di oggi", () => {
    const r = (profilo_id: string, g: number) => ({ profilo_id, data_evento: `2026-12-${g}` });
    expect([...chiTimbraDiSolito([r("a", 15), r("a", 16), r("a", 17), r("b", 15), r("b", 15), r("b", 16), r("b", 22)], "2026-12-22")]).toEqual(["a"]);
  });
});

describe("riquadro", () => {
  afterEach(cleanup);
  const persone = attesiOggi({ ...base, profili: [scheda("a"), scheda("b"), scheda("c", { reparto: "Ufficio" })], live: [{ id: "b", last_tipo: "entrata", last_ora: "08:05" }] }) as PersonaOggi[];
  it("apre su chi manca, con telefono e registrazione", () => {
    const registra = vi.fn();
    render(<PannelloPresenze persone={persone} onRegistra={registra} />);
    // Tutti i gruppi in vista, chi manca per primo; il numero in alto restringe a quel gruppo.
    expect(screen.getByRole("button", { name: /Mancano\s*1/ }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("Doveva entrare alle 08:00")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Chiama a X" }).getAttribute("href")).toBe("tel:3331234");
    fireEvent.click(screen.getByRole("button", { name: "Registra: a X" }));
    expect(registra).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByRole("button", { name: /In azienda\s*1/ }));
    expect(screen.getByText(/dalle 08:05/)).toBeTruthy(); expect(screen.queryByText("a X")).toBeNull();
    expect(screen.queryByRole("button", { name: /Assenti/ })).toBeNull(); // i gruppi vuoti non si vedono
  });
  it("chi può solo guardare non registra", () => {
    render(<PannelloPresenze persone={persone} />);
    expect(screen.queryByRole("button", { name: /Registra/ })).toBeNull();
  });
});
