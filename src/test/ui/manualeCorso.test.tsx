import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import ManualeCorso from "@/components/guide/ManualeCorso";
import { capitoliManuale } from "@/lib/guide/manuale";

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/useVociImpostazioni", () => ({ useVociImpostazioni: () => ({ voci: [] as never[], isMobile: false }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/guide/archivio", async originale => ({
  ...(await originale<typeof import("@/lib/guide/archivio")>()),
  filtroPermessi: () => () => true,
  caricaArchivio: async () => ({
    guide: [{ id: "fatt-registra-incasso", titolo: "Come registro un incasso?", percorso: "/azienda/documenti", domande: [] as string[], faq: [] as never[], testo: "incasso", verificata: true, blocco: 0 }],
    dettaglio: async () => ({ passi: ["Apri la fattura."], errori: [] as never[], faq: [] as never[], correlate: [] as never[] }),
  }),
}));

describe("manuale come corso", () => {
  it("ogni guida è una lezione, una volta sola", () => {
    const guide = [{ id: "fatt-a", percorso: "/azienda/documenti" }, { id: "xyz", percorso: "/azienda/documenti" }];
    expect(capitoliManuale(guide).flatMap(c => c.lezioni.map(g => g.id))).toEqual(["fatt-a", "xyz"]);
  });
  it("si apre la lezione, si segna come vista e l'avanzamento resta", async () => {
    render(<MemoryRouter><ManualeCorso chiudi={() => {}} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Comincia/ }));
    expect(await screen.findByText("Apri la fattura.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Fatta, finisci/ }));
    expect(screen.getByText("1 lezioni viste su 1")).toBeTruthy();
    expect(localStorage.getItem("eic-manuale-viste:u1")).toContain("fatt-registra-incasso");
  });
});
