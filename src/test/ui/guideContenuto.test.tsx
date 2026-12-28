import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import GuideContenuto from "@/components/guide/GuideContenuto";

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/useVociImpostazioni", () => ({ useVociImpostazioni: () => ({ voci: [], isMobile: false }) }));
vi.mock("@/lib/guide/archivio", async originale => ({
  ...(await originale<typeof import("@/lib/guide/archivio")>()),
  filtroPermessi: () => () => true,
  caricaArchivio: async () => ({
    guide: [{ id: "fatt-registra-incasso", titolo: "Come registro un incasso?", percorso: "/azienda/documenti", domande: [], faq: [], testo: "incasso", verificata: true, blocco: 0, video: true }],
    dettaglio: async () => ({ passi: ["Apri la fattura."], errori: [], faq: [], correlate: [] }),
  }),
}));

describe("guide divise per argomento", () => {
  it("dall'argomento si arriva alla guida", async () => {
    render(<MemoryRouter><GuideContenuto /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Fatture e pagamenti/ }));
    expect(screen.getByLabelText("Con video")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Come registro un incasso/ }));
    expect(await screen.findByText("Apri la fattura.")).toBeTruthy();
  });
});
