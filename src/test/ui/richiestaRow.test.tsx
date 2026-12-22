import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const collega = vi.hoisted(() => vi.fn());
const decidi = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useRichieste", () => ({ useCollegaRichiesta: () => ({ mutate: collega, isPending: false }), useRichieste: () => ({ data: [] as unknown[] }), useCreateRichiesta: () => ({}), useUpdateRichiestaStato: () => ({ mutate: decidi, isPending: false }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/useHrFestivita", () => ({ useHrFestivita: () => ({ data: [] as unknown[] }) }));
vi.mock("@tanstack/react-query", async (vero) => ({ ...(await vero<object>()), useQuery: () => ({ data: null as null }) }));

import { MemoryRouter } from "react-router-dom";
import { colleghiGiaAssenti, gruppiRichieste, ordinaRichieste } from "@/lib/personale/richieste";
import { oreAmmesse } from "@/lib/personale/tipiRichiesta";
import { CollegaPersona, DettaglioRichiesta } from "@/components/personale/richieste/DettaglioRichiesta";
import { RichiestaRow } from "@/components/personale/richieste/RichiestaRow";

const base = {
  id: "r1", tipo: "ferie", stato: "in_attesa", data_inizio: "2026-10-05", data_fine: "2026-10-07",
  created_at: "2026-10-01T10:00:00Z", profilo_id: "p1", ore_richieste: null,
  profilo: { id: "p1", nome: "Anna", cognome: "Verdi", colore_avatar: "#0EA5E9", reparto: null, mansione: null },
} as never;

const oggi = "2026-10-01";

describe("riga di una richiesta", () => {
  it("dice chi, che cosa e quando, e apre il dettaglio: da lì si decide", () => {
    const onClick = vi.fn();
    render(<RichiestaRow richiesta={base} oggi={oggi} onClick={onClick} giaAssenti={["Luca Rossi", "Sara Neri"]} />);
    expect(screen.getByText("Anna Verdi")).toBeTruthy();
    expect(screen.getByText(/2 colleghi già assenti/)).toBeTruthy();
    expect(screen.getByText(/3 giorni/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it("senza scheda del personale lo dice", () => {
    render(<RichiestaRow richiesta={{ ...(base as object), profilo: undefined, profilo_id: null } as never} oggi={oggi} onClick={() => {}} />);
    expect(screen.getByText("Dipendente non collegato")).toBeTruthy();
    expect(screen.getByText("Da collegare")).toBeTruthy();
  });
  it("in attesa con la data passata lo dice; già decisa mostra l'esito", () => {
    const { rerender } = render(<RichiestaRow richiesta={{ ...(base as object), data_inizio: "2020-01-02", data_fine: "2020-01-02" } as never} oggi={oggi} onClick={() => {}} />);
    expect(screen.getByText(/Data già passata/)).toBeTruthy();
    expect(screen.queryByText(/→/)).toBeNull();
    rerender(<RichiestaRow richiesta={{ ...(base as object), stato: "revocata" } as never} oggi={oggi} onClick={() => {}} />);
    expect(screen.getByText("Revocata")).toBeTruthy();
  });
});

describe("dettaglio", () => {
  const mostra = (puoDecidere: boolean, altro: object = {}) => render(<MemoryRouter><DettaglioRichiesta richiesta={{ ...(base as object), tipo: "malattia", note_risposta: null, motivo: null, ...altro } as never} profili={[]} assenti={[{ nome: "Luca Rossi", dal: "2026-10-05", al: "2026-10-05" }]} puoDecidere={puoDecidere} onDecisa={() => {}} /></MemoryRouter>);
  beforeEach(() => decidi.mockReset());
  it("chi approva vede chi manca e la risposta scritta arriva con la decisione", () => {
    mostra(true);
    expect(screen.getByText(/Luca Rossi/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Risposta (facoltativa)"), { target: { value: "Siamo in pochi" } });
    fireEvent.click(screen.getByRole("button", { name: "Rifiuta" }));
    expect(decidi.mock.calls[0][0]).toEqual({ id: "r1", stato: "rifiutata", note_risposta: "Siamo in pochi" });
  });
  it("chi non approva vede tutto ma non decide; una richiesta senza scheda non si decide", () => {
    const { unmount } = mostra(false);
    expect(screen.queryByRole("button", { name: "Approva" })).toBeNull();
    expect(screen.getByText("Decide un amministratore dell'azienda.")).toBeTruthy();
    unmount();
    mostra(true, { profilo_id: null });
    expect(screen.queryByRole("button", { name: "Approva" })).toBeNull();
    expect(screen.getByRole("button", { name: "Collega" })).toBeTruthy();
  });
});

describe("elenco", () => {
  const r = (id: string, stato: string, dal: string, al = dal, tipo = "ferie", profilo_id = id) => ({ id, stato, data_inizio: dal, data_fine: al, tipo, profilo_id, profilo: { nome: id, cognome: "" } });
  const tutte = [r("a", "approvata", "2026-09-30", "2026-10-02"), r("b", "approvata", "2026-11-05"), r("c", "approvata", "2026-10-20"), r("d", "approvata", "2026-08-01"), r("e", "in_attesa", "2026-09-01"), r("f", "in_attesa", "2026-10-09"), r("g", "revocata", "2026-10-09")];
  const forma = (v: "da_decidere" | "approvate" | "chiuse") => gruppiRichieste(v, tutte, oggi).map((g) => [g.titolo, g.righe.map((x) => x.id).join("")]);
  it("divide quello da fare, chi manca oggi, chi mancherà e lo storico", () => {
    expect(forma("da_decidere")).toEqual([["Data già passata", "e"], ["Da decidere", "f"]]);
    expect(forma("approvate")).toEqual([["In corso oggi", "a"], ["Prossime", "cb"], ["Passate", "d"]]);
    expect(forma("chiuse")).toEqual([["", "g"]]);
  });
  it("tra i colleghi assenti non conta chi ha solo uno straordinario o un rimborso", () => {
    const altre = [r("x", "approvata", "2026-10-09", "2026-10-09", "straordinario"), r("y", "approvata", "2026-10-09", "2026-10-09", "malattia")];
    expect(colleghiGiaAssenti(r("f", "in_attesa", "2026-10-09"), altre)).toHaveLength(1);
    expect(colleghiGiaAssenti(r("f", "in_attesa", "2026-10-09", "2026-10-09", "rimborso"), altre)).toEqual([]);
  });
  it("le ore si chiedono solo per un giorno e solo dove hanno senso", () => {
    expect(oreAmmesse("legge_104", "2026-10-09", "2026-10-09")).toBe(true);
    expect(oreAmmesse("permesso", "2026-10-09", "2026-10-10")).toBe(false);
    expect(oreAmmesse("malattia", "2026-10-09", "2026-10-09")).toBe(false);
  });
});

describe("richiesta senza scheda del personale", () => {
  beforeEach(() => collega.mockReset());
  const orfana = { ...(base as object), profilo_id: null } as never;
  it("propone la persona che l'ha mandata e la collega", () => {
    render(<CollegaPersona richiesta={orfana} profili={[{ id: "p1", nome: "Anna", cognome: "Verdi", attivo: true }] as never} abilitato />);
    fireEvent.click(screen.getByRole("button", { name: "Collega" }));
    expect(collega).toHaveBeenCalledWith({ richiesta: orfana, profiloId: "p1" });
  });
  it("senza una persona scelta non si collega, e chi non approva non vede il comando", () => {
    const { rerender } = render(<CollegaPersona richiesta={{ ...(base as object), profilo_id: null, profilo: undefined } as never} profili={[]} abilitato />);
    expect((screen.getByRole("button", { name: "Collega" }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<CollegaPersona richiesta={orfana} profili={[]} abilitato={false} />);
    expect(screen.queryByRole("button", { name: "Collega" })).toBeNull();
  });
});

it("le richieste da decidere stanno in cima, dalla più vicina", () => {
  const r = (id: string, stato: string, data_inizio: string) => ({ id, stato, data_inizio, data_fine: data_inizio });
  expect(ordinaRichieste([r("a", "approvata", "2026-12-20"), r("b", "in_attesa", "2026-12-30"), r("c", "rifiutata", "2026-12-01"), r("d", "in_attesa", "2026-12-07")]).map((x) => x.id)).toEqual(["d", "b", "a", "c"]);
});
