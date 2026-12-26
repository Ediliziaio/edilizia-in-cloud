import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioSidebar } from "@/components/accountant/StudioSidebar";
import { BarraLaterale } from "@/components/agenzia/BarraLaterale";
import { SidebarProvider } from "@/components/ui/sidebar";
import type { AccountantFirmRow } from "@/hooks/accountant/useAccountantPortalData";

const esci = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u", email: "u@esempio.it" }, profile: { first_name: "Marco", last_name: "Riva" }, signOut: esci,
  multiCompanyAccesses: [{ company_id: "a", access_role: "company_admin", company: { name: "Impresa Alfa" } }] }) }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({ useAccountantCompanies: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/agenzia/useApriCliente", () => ({ useApriCliente: () => ({ apri: vi.fn(), inApertura: null as string | null }) }));

const studio = { id: "s", name: "Studio Bianchi" } as AccountantFirmRow;
const AREE = [
  { area: "studio", via: "/commercialista/clienti", attiva: "Elenco clienti", conteggio: "Inbox", menu: <StudioSidebar firm={studio} conti={{ inbox: 3, richieste: 0 }} onEsci={esci} /> },
  { area: "agenzia", via: "/agenzia/clienti/a", attiva: "Panoramica", conteggio: "Attività", menu: <BarraLaterale daFare={3} scelta={false} onScelta={vi.fn()} /> },
];
const guscio = () => document.querySelector<HTMLElement>(".menu-passaggio")!;
const largo = () => guscio().dataset.stretto === undefined;
const righe = () => [...guscio().querySelectorAll("a, button")].filter((x) => !/Tieni aperto|Chiudi da solo/.test(x.getAttribute("aria-label") ?? "")).map((x) => x.textContent);
const passa = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => { window.innerWidth = 1440; localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); esci.mockClear(); });

describe.each(AREE)("menu a scomparsa: $area", ({ via, attiva, conteggio, menu }) => {
  const apri = () => render(<MemoryRouter initialEntries={[via]}><SidebarProvider pannelloSotto={1280} aScomparsa chi="u">{menu}</SidebarProvider></MemoryRouter>);

  it("si apre al passaggio con le stesse righe, e si richiude", () => {
    apri();
    expect(largo()).toBe(false);
    const prima = righe();
    fireEvent.pointerEnter(guscio().querySelector(".menu-passaggio-pannello")!, { pointerType: "mouse" });
    passa(200);
    expect(largo()).toBe(true);
    expect(righe()).toEqual(prima);
    fireEvent.pointerLeave(guscio().querySelector(".menu-passaggio-pannello")!, { pointerType: "mouse" });
    passa(600);
    expect(largo()).toBe(false);
  });

  it("lo spillo lo tiene fisso, con la scelta della persona", () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Tieni aperto" }));
    expect(guscio()).toHaveAttribute("data-fisso");
    expect(localStorage.getItem("eic-menu-laterale:v1:u")).toBe("fisso");
  });

  it("da stretto restano la pagina aperta, il conteggio e l'uscita", () => {
    apri();
    expect(screen.getByRole("link", { name: attiva })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: new RegExp(`^${conteggio}`) }).querySelector(".menu-conteggio")).toHaveTextContent("3");
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    expect(esci).toHaveBeenCalledOnce();
  });
});
