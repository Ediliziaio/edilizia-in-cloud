import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { GalleriaImmaginiCatalogo } from "@/components/listino/GalleriaImmaginiCatalogo";
import { alleggerisciFoto } from "@/lib/commesse/riduciFoto";

// Una foto fatta col telefono pesa 3-8 MB. Dove il limite era 3 o 10 MB veniva rifiutata
// senza provare ad alleggerirla (trovato il 25/12/2026 provando i caricamenti dal telefono).
const MB = 1024 * 1024;
const foto = (nome: string, mb: number) => new File([new Uint8Array(mb * MB)], nome, { type: "image/jpeg" });
let aperte = 0, massimo = 0;

beforeEach(() => {
  aperte = 0; massimo = 0;
  vi.stubGlobal("createImageBitmap", vi.fn(async () => {
    aperte++; massimo = Math.max(massimo, aperte); await Promise.resolve();
    return { width: 4032, height: 3024, close: () => { aperte--; } };
  }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (ok) { ok(new Blob([new Uint8Array(MB)], { type: "image/jpeg" })); });
  URL.createObjectURL = vi.fn(() => "blob:foto"); URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("foto del telefono", () => {
  it("una foto da 6 MB entra fra le immagini della linea, che ne accetta 3", async () => {
    const cambia = vi.fn();
    const { container } = render(<GalleriaImmaginiCatalogo value={[]} onChange={cambia} />);
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [foto("cantiere.jpg", 6)] } });
    await waitFor(() => expect(cambia).toHaveBeenCalled());
    expect(cambia.mock.calls[0][0][0].file.size).toBe(MB);
  });
  it("più foto si aprono una alla volta e restano nell'ordine scelto", async () => {
    const esito = await alleggerisciFoto([foto("a.jpg", 4), foto("b.jpg", 5), foto("c.jpg", 6)]);
    expect(esito.map((f) => f.name)).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    expect(massimo).toBe(1);
  });
  it.each([
    "src/hooks/useArticleImageUpload.ts", "src/hooks/useListinoEntityImage.ts", "src/hooks/useCompanyPhotoLibrary.ts",
    "src/components/orders/OrderItemAttachments.tsx", "src/components/employees/EmployeeAttachments.tsx", "src/components/employees/ExternalTeamAttachments.tsx",
    "src/components/tickets/TicketAttachments.tsx", "src/components/tickets/TicketChat.tsx", "src/components/tickets/NuovoTicketForm.tsx",
    "src/components/quotes/QuoteFromCaptureDialog.tsx", "src/components/quotes/AIQuotePanel.tsx", "src/components/silvio/SilvioChatSheet.tsx",
  ])("%s alleggerisce prima di controllare il peso", (file) => {
    const testo = readFileSync(file, "utf8");
    const riduce = testo.search(/await (riduciFoto|alleggerisciFoto)\(/), controlla = testo.search(/size (>|<=) MAX_/);
    expect(riduce).toBeGreaterThan(0);
    expect(riduce).toBeLessThan(controlla);
  });
});
