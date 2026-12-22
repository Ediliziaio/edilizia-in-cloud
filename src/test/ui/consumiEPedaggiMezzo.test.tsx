import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ConsumiCarburante } from "@/components/mezzi/ConsumiCarburante";
import { PedaggiCarburanteMezzo } from "@/components/mezzi/PedaggiCarburanteMezzo";
import type { MezzoPedaggi } from "@/hooks/usePedaggi";
import type { Pedaggio } from "@/lib/mezzi/pedaggi";

const m = vi.hoisted(() => ({ usePedaggi: vi.fn(), perms: { isAdmin: false, canViewMezzi: true, canViewOrders: true, canViewCosts: true } }));
vi.mock("@/hooks/usePedaggi", () => ({ usePedaggi: m.usePedaggi }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.perms }));
vi.mock("@/types/mezzi", async (o) => ({ ...(await o<object>()), oggiIso: () => "2026-12-22" }));

const r = (id: string, giorno: string, litri: number, km: number): Partial<Pedaggio> => ({ id, giorno, ora: null, litri, km, importo: litri * 1.7, mezzo_id: "m1", descrizione: null });
const elenco: { mezzi: MezzoPedaggi[]; movimenti: Partial<Pedaggio>[] } = { mezzi: [{ id: "m1", nome: "Ducato", targa: null }], movimenti: [r("a", "2026-09-28", 60, 10_000), r("b", "2026-10-08", 50, 10_500), r("c", "2026-10-12", 20, 9_000)] };

describe("consumi e costi del furgone a schermo", () => {
  beforeEach(() => { m.usePedaggi.mockReset(); m.perms.canViewCosts = true; });
  it("mostra la media del mese e il rifornimento da guardare, in un periodo che il database accetta", () => {
    m.usePedaggi.mockReturnValue({ data: elenco });
    render(<ConsumiCarburante mese="2026-10" fine="2026-10-31" />);
    expect(m.usePedaggi).toHaveBeenCalledWith("2026-07-31", "2026-10-31", true, "carburante");
    expect(screen.getByText("Ducato")).toBeInTheDocument();
    expect(screen.getByText("10,0 L/100 km")).toBeInTheDocument();
    expect(screen.getByText(/chilometri da controllare/)).toHaveTextContent("12/10/2026");
  });
  it("nella scheda ci sono solo i mesi con spesa, e senza permesso Costi non si chiede niente", () => {
    m.usePedaggi.mockImplementation((_d: string, _a: string, _v: boolean, tipo?: string) => ({ data: tipo === "carburante" ? undefined : elenco }));
    const { unmount, container } = render(<MemoryRouter><PedaggiCarburanteMezzo mezzoId="m1" /></MemoryRouter>);
    expect(screen.getByRole("rowheader", { name: "Pedaggi" })).toBeInTheDocument();
    expect(screen.queryByRole("rowheader", { name: "Carburante" })).not.toBeInTheDocument();
    expect(container.querySelector("a")).toHaveAttribute("href", "/azienda/mezzi/pedaggi?mese=2026-10");
    unmount();
    m.perms.canViewCosts = false; m.usePedaggi.mockClear(); m.usePedaggi.mockReturnValue({ data: undefined });
    const vuoto = render(<MemoryRouter><PedaggiCarburanteMezzo mezzoId="m1" /></MemoryRouter>);
    expect(m.usePedaggi.mock.calls.every((c) => c[2] === false)).toBe(true);
    expect(vuoto.container).toBeEmptyDOMElement();
  });
});
