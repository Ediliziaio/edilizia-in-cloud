import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { webcrypto } from "node:crypto";
import { Blob as NodeBlob } from "node:buffer";
import { DEMO_COMPANY_2_ID } from "@/lib/constants/demoCompany";
import { InviaFirmaCard } from "@/components/moduli/InviaFirmaCard";
const api = vi.hoisted(() => ({ send: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/moduli/quoteBridge", () => ({
  getModuleQuote: async (): Promise<null> => null,
  upsertModuleQuote: api.save,
  sendModuleQuoteSignature: api.send,
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canEditPreventivi: true, isLoading: false }),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "demo" } }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/shared/PdfBlobLivePreviewPanel", () => ({
  PdfBlobLivePreviewPanel: ({ headerLabel }: { headerLabel: string }) => (
    <p>{headerLabel}</p>
  ),
}));
beforeEach(() => {
  vi.stubEnv("VITE_UFFICIO_LOCAL_COPY", "1");
  vi.stubGlobal("crypto", webcrypto);
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function monta(
  total = 122,
  email = "demo@example.invalid",
  id = "b1",
  content?: string,
) {
  const generaPdfBlob = vi.fn(async () => {
    if (content) return new NodeBlob([content]) as unknown as Blob;
    const { PDFDocument } = await import("pdf-lib");
    const pdf = await PDFDocument.create();
    pdf.addPage();
    return new NodeBlob([new Uint8Array(await pdf.save())]) as unknown as Blob;
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InviaFirmaCard
        companyId={DEMO_COMPANY_2_ID}
        moduleKey="bagni"
        progettoId={id}
        titolo="B01"
        nomeModello="Bagno completo"
        clientName="Demo"
        clientEmail={email}
        subtotal={total / 1.22}
        vatAmount={total - total / 1.22}
        total={total}
        generaPdfBlob={generaPdfBlob}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Controlla e simula firma"));
  return generaPdfBlob;
}
it.each(["firma", "rifiuto"])(
  "simula %s sul documento completo senza inviare",
  async (action) => {
    const genera = monta();
    await waitFor(() => expect(screen.getByText("Simula invio")).toBeEnabled());
    fireEvent.click(screen.getByText("Simula invio"));
    fireEvent.click(await screen.findByText("Simula " + action));
    expect(screen.getByText(/Esito simulato/)).toHaveTextContent(
      action === "firma" ? "accettato" : "rifiutato",
    );
    expect(screen.getByText(/SHA-256/)).toHaveTextContent(/[a-f0-9]{64}/);
    expect(genera).toHaveBeenCalledWith("firma");
    expect(api.save).not.toHaveBeenCalled();
    expect(api.send).not.toHaveBeenCalled();
  },
);
it("controlla destinatario e documento", async () => {
  monta(122, "");
  expect(screen.getByText("Simula invio")).toBeDisabled();
  cleanup();
  monta(122, "demo@example.invalid", "b1", "%PDF-1.7 troncato");
  await waitFor(() => expect(screen.getByText("Simula invio")).toBeEnabled());
  fireEvent.click(screen.getByText("Simula invio"));
  expect(await screen.findByRole("alert")).toHaveTextContent("PDF");
});
it("mantiene il confronto separato per progetto durante la modifica", async () => {
  for (const [i, nome] of ["Base posa", "Posa plus"].entries()) {
    monta(122 * (i + 1));
    const input = await screen.findByLabelText("Nome alternativa");
    fireEvent.change(input, { target: { value: nome } });
    fireEvent.click(screen.getByText("Memorizza importi"));
    expect(screen.getByText(new RegExp(nome + " ·"))).toBeInTheDocument();
    if (i === 1) expect(screen.getByText(/Base posa ·/)).toBeInTheDocument();
    cleanup();
  }
  monta(244, "demo@example.invalid", "b2");
  expect(screen.queryByText(/Base posa ·/)).toBeNull();
});
