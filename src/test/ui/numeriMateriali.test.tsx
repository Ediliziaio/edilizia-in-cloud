/** «1.250» scritto a mano nei campi dell'ordine e della bolla vale milleduecentocinquanta (23/12/2026). */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PurchaseOrderItem } from "@/hooks/usePurchaseOrders";
import type { Warehouse } from "@/hooks/useWarehouses";

vi.mock("@/hooks/useWarehouses", () => ({ useWarehouses: (): { warehouses: Warehouse[] } => ({ warehouses: [] }) }));
vi.mock("@/components/orders/CommessaCombobox", () => ({ CommessaCombobox: (): null => null }));
vi.mock("@/components/orders/ArticleCombobox", () => ({ ArticleCombobox: (): null => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { CampoVoceRdo } from "@/components/rdo/CampoVoceRdo";
import { DestinazioniRigaOdaDialog } from "@/components/orders/DestinazioniRigaOdaDialog";
import { PurchaseOrderItemRow } from "@/components/orders/PurchaseOrderItemRow";

afterEach(cleanup);

const riga = {
  id: "i", description: "Gres", quantity: 40, unit_price: 95, discount_percent: 0, vat_rate: 10, unit_of_measure: "mq",
  quantity_received: 0, line_total: 3800, price_pending: false,
} as PurchaseOrderItem;

function apriRiga(patch: Partial<PurchaseOrderItem> = {}) {
  const onUpdate = vi.fn().mockResolvedValue(undefined);
  render(<table><tbody><PurchaseOrderItemRow item={{ ...riga, ...patch }} isEditable showReceived={false} onUpdate={onUpdate} onDelete={() => {}} /></tbody></table>);
  return onUpdate;
}
function scrivi(etichetta: string, testo: string) {
  const campo = screen.getByLabelText(etichetta);
  fireEvent.change(campo, { target: { value: testo } });
  fireEvent.blur(campo);
  return campo;
}

describe("riga dell'ordine d'acquisto", () => {
  it.each([["1.250", 1250, "1.250,00"], ["1.250,50", 1250.5, "1.250,50"], ["23,5", 23.5, "23,50"]])("il prezzo «%s» si salva giusto e si rivede com'è stato capito", async (testo, valore, mostrato) => {
    const onUpdate = apriRiga();
    const campo = scrivi("Prezzo di acquisto", testo);
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ unit_price: valore, price_pending: false }));
    expect(campo).toHaveValue(mostrato);
  });
  it("la quantità «1.250» è milleduecentocinquanta", async () => {
    const onUpdate = apriRiga();
    expect(scrivi("Quantità", "1.250")).toHaveValue("1250");
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ quantity: 1250 }));
  });
  it("una quantità coi millesimi si apre e si richiude senza cambiare", () => {
    const onUpdate = apriRiga({ quantity: 12.125 });
    const campo = screen.getByLabelText("Quantità");
    expect(campo).toHaveValue("12,125");
    fireEvent.blur(campo);
    expect(onUpdate).not.toHaveBeenCalled();
  });
  it("un prezzo che non si legge non si salva e torna quello di prima", () => {
    const onUpdate = apriRiga();
    expect(scrivi("Prezzo di acquisto", "12a")).toHaveValue("95,00");
    expect(onUpdate).not.toHaveBeenCalled();
  });
  it("lo sconto in euro «1.250» vale milleduecentocinquanta", async () => {
    const onUpdate = apriRiga();
    scrivi("Sconto riga in euro", "1.250");
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ discount_fixed: 1250 }));
  });
});

it("la quantità chiesta in un'offerta accetta le migliaia", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  render(<CampoVoceRdo campo="quantita" valore={15} disabled={false} onSave={save} />);
  const campo = scrivi("Quantità richiesta", "1.250,5");
  await waitFor(() => expect(save).toHaveBeenCalledWith(1250.5));
  await waitFor(() => expect(campo).toHaveValue("1250,5"));
});

it("le destinazioni conservano i millesimi e leggono le migliaia", async () => {
  const salva = vi.fn().mockResolvedValue(undefined);
  render(<DestinazioniRigaOdaDialog item={{ ...riga, quantity: 12.125 }} commessaId="c" onClose={vi.fn()} onSave={salva} />);
  expect(screen.getByLabelText("Quantità ordinata")).toHaveValue("12,125");
  fireEvent.change(screen.getByLabelText("Quantità ordinata"), { target: { value: "1.250" } });
  expect(screen.getByRole("button", { name: "Salva destinazioni" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Quantità destinazione 1"), { target: { value: "1.250" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva destinazioni" }));
  await waitFor(() => expect(salva).toHaveBeenCalledWith({ quantity: 1250, destinazioni_previste: [{ tipo: "commessa", id: "c", quantita: 1250 }] }));
});
