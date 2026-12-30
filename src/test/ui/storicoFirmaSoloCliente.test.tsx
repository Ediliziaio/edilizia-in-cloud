import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TimelineItem } from "@/pages/azienda/StoricoImpianto";
import type { VoceStorico } from "@/lib/manutenzione/storico";

afterEach(cleanup);

const riga: Omit<VoceStorico, "firma_tecnico_url" | "firma_cliente"> = {
  id: "r1", ticket_id: "t1", created_at: "2026-12-01T08:00:00Z", stato: null, stato_chiusura: null,
  note_chiusura: null, ore_lavoro: null, ore_lavoro_effettive: null, foto_chiusura: null, foto_urls: null,
};
const mostra = (firme: { firma_tecnico_url: string | null; firma_cliente: string | null }) =>
  render(<MemoryRouter><TimelineItem rapportino={{ ...riga, ...firme }} onFirmaOra={() => {}} /></MemoryRouter>);

describe("Storico impianto — rapportino firmato solo dal cliente", () => {
  it("dice che manca il tecnico, e lascia «Firma ora»", () => {
    mostra({ firma_tecnico_url: null, firma_cliente: "data:image/png;base64,x" });
    expect(screen.getByText("Firmato dal cliente, manca il tecnico")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Firma ora/ })).toBeInTheDocument();
  });

  it("con la firma del tecnico resta «Firmato»", () => {
    mostra({ firma_tecnico_url: "x", firma_cliente: "y" });
    expect(screen.getByText("Firmato")).toBeInTheDocument();
    expect(screen.queryByText("Firmato dal cliente, manca il tecnico")).toBeNull();
  });
});
