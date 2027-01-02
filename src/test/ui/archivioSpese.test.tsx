import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ArchivioSpese } from "@/components/costi/ArchivioSpese";
import type { VoceArchivio } from "@/lib/costi/speseRicevute";

const vista = vi.hoisted(() => ({ mobile: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => vista.mobile }));
const spesa: VoceArchivio = {
  id: "a",
  name: "Ferramenta",
  amount: 100,
  vat_rate: 22,
  order_id: "ordine",
  mezzo_id: null,
  allocations: null,
  category: "Materiale",
  due_date: "2027-01-02",
  documento_data: null,
  is_paid: false,
  payment_method: null,
  notes: "Consegna al piano",
};
function Archivio() {
  const [aperto, espandi] = useState<string>();
  return (
    <ArchivioSpese
      righe={[spesa, { ...spesa, id: "b", name: "Bar", amount: 9, vat_rate: 0, due_date: "2027-01-01" }]}
      persone={{ a: { dipendente: "Marco Demo", registrataDa: "Anna Demo", pagamento: "soldi_miei" } }}
      limite={2}
      dove={() => "C-002"}
      aperto={aperto}
      espandi={espandi}
      dettagli={(r) => <span>Allegato {r.id}</span>}
    />
  );
}
afterEach(() => {
  cleanup();
  vista.mobile = false;
});

it("ordina le righe per totale numerico e apre il dettaglio corretto dopo il riordino", async () => {
  render(<Archivio />);
  const tabella = within(screen.getByRole("table"));
  expect(tabella.getAllByRole("columnheader")).toHaveLength(12);
  expect(tabella.getAllByRole("row")).toHaveLength(3);
  fireEvent.click(tabella.getByRole("button", { name: "Totale" }));
  expect(tabella.getAllByRole("row")[1]).toHaveTextContent("Bar");
  fireEvent.click(tabella.getByText("Ferramenta"));
  const dialog = await screen.findByRole("dialog", { name: "Ferramenta" });
  expect(dialog).toHaveTextContent("122,00");
  expect(dialog).toHaveTextContent("Presentata daMarco Demo");
  expect(dialog).toHaveTextContent("Registrata daAnna Demo");
  expect(dialog).toHaveTextContent("Anticipo personale");
  expect(dialog).toHaveTextContent("Consegna al piano");
  expect(dialog).toHaveTextContent("Allegato a");
});
it("su telefono conserva le schede e apre gli allegati della spesa selezionata", async () => {
  vista.mobile = true;
  render(<Archivio />);
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(screen.getByText("Bar"));
  expect(await screen.findByRole("dialog")).toHaveTextContent("Allegato b");
});
