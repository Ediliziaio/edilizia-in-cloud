import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { OperationalPriorities, type OperationalPriority } from "@/components/admin/dashboard/OperationalPriorities";
import { adminBriefingSchema } from "@/lib/admin/dashboardPayloads";
afterEach(cleanup);
const items: OperationalPriority[] = Array.from({ length: 9 }, (_, i) => ({ urgenza: i === 7 || i === 4 ? 1 : i < 4 ? 2 : 3, tipo: `case-${i}`, titolo: `Segnalazione ${i}`, dettaglio: `Dettaglio sintetico ${i}`, dove: `/admin/aziende?caso=${i}` }));
describe("Priorità operative compatte", () => {
  it("presenta solo tre priorità ordinate, con conteggi trasparenti e accesso a tutte", () => {
    const before = JSON.stringify(items); render(<MemoryRouter><OperationalPriorities items={items} /></MemoryRouter>);
    const region = screen.getByRole("region", { name: "Priorità operative" });
    expect(within(region).getAllByRole("listitem")).toHaveLength(3);
    expect(within(region).getByText("2 urgenti")).toBeInTheDocument(); expect(within(region).getByText("9 segnalazioni")).toBeInTheDocument();
    expect(within(region).getAllByRole("listitem")[0]).toHaveTextContent("Segnalazione 4");
    expect(within(region).queryByText("Dettaglio sintetico 4")).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Mostra altre 6 segnalazioni" }));
    expect(within(region).getAllByRole("listitem")).toHaveLength(9);
    expect(within(region).getAllByRole("link", { name: /^Apri:/ })).toHaveLength(9);
    expect(within(region).getByRole("link", { name: "Apri: Segnalazione 7" })).toHaveAttribute("href", "/admin/aziende?caso=7");
    fireEvent.click(screen.getByRole("button", { name: "Mostra meno" })); expect(within(region).getAllByRole("listitem")).toHaveLength(3);
    expect(JSON.stringify(items)).toBe(before);
  });
  it("un riepilogo senza problemi è compatto e non crea azioni", () => {
    render(<MemoryRouter><OperationalPriorities items={[]} /></MemoryRouter>);
    expect(screen.getByText("Nessuna criticità rilevata dai controlli operativi.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument(); expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
  it("non considera sano un riepilogo con flag e segnalazioni incoerenti", () => {
    expect(adminBriefingSchema.safeParse({ giorno: "2026-12-10", tutto_a_posto: false, voci: [], calcolato_il: null }).success).toBe(false);
  });
});
