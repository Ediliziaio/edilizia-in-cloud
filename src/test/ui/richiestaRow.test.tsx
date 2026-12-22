import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const collega = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useRichieste", () => ({ useCollegaRichiesta: () => ({ mutate: collega, isPending: false }), useRichieste: () => ({ data: [] as unknown[] }), useCreateRichiesta: () => ({}), useUpdateRichiestaStato: () => ({}) }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));

import { ordinaRichieste } from "@/lib/personale/richieste";
import { CollegaPersona, RichiestaRow } from "@/pages/azienda/personale/tabs/TabRichieste";

const base = {
  id: "r1", tipo: "ferie", stato: "in_attesa", data_inizio: "2026-10-05", data_fine: "2026-10-07",
  created_at: "2026-10-01T10:00:00Z", profilo_id: "p1", ore_richieste: null,
  profilo: { id: "p1", nome: "Anna", cognome: "Verdi", colore_avatar: "#0EA5E9", reparto: null, mansione: null },
} as never;

describe("riga di una richiesta", () => {
  it("mostra il nome e, in attesa, i pulsanti Approva e Rifiuta che non aprono la scheda", () => {
    const onClick = vi.fn(); const onApprova = vi.fn(); const onRifiuta = vi.fn();
    render(<RichiestaRow richiesta={base} onClick={onClick} onApprova={onApprova} onRifiuta={onRifiuta} giaAssenti={["Luca Rossi", "Sara Neri"]} />);
    expect(screen.getByText("Anna Verdi")).toBeTruthy();
    expect(screen.getByText(/2 colleghi già assenti/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Approva/ }));
    expect(onApprova).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Rifiuta/ }));
    expect(onRifiuta).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });
  it("senza profilo la riga dice «Dipendente non collegato» e non si può approvare da lì", () => {
    render(<RichiestaRow richiesta={{ ...(base as object), profilo: undefined, profilo_id: null } as never} onClick={() => {}} onApprova={() => {}} onRifiuta={() => {}} />);
    expect(screen.getByText("Dipendente non collegato")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Approva/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("in attesa con la data passata lo dice", () => {
    render(<RichiestaRow richiesta={{ ...(base as object), data_inizio: "2020-01-02", data_fine: "2020-01-02" } as never} onClick={() => {}} />);
    expect(screen.getByText(/Data già passata/)).toBeTruthy();
  });
  it("una richiesta già approvata non ha i pulsanti", () => {
    render(<RichiestaRow richiesta={{ ...(base as object), stato: "approvata" } as never} onClick={() => {}} onApprova={() => {}} onRifiuta={() => {}} />);
    expect(screen.queryByRole("button", { name: /Approva/ })).toBeNull();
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
