import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { useScannerScontrino } from "@/lib/campo/useScannerScontrino";
import { ScontrinoPasto } from "@/components/campo/ScontrinoPasto";
import CampoSpese from "@/pages/campo/CampoSpese";
import { destinazioni } from "@/lib/campo/condivisione";

const m = vi.hoisted(() => ({
  invoke: vi.fn(),
  offline: vi.fn(),
  automatica: vi.fn(),
  insert: vi.fn(),
}));
vi.mock("@/lib/campo/timbra", () => ({ senzaRete: m.offline }));
vi.mock("@/lib/campo/compressImage", () => ({
  compressImage: async (f: File) => f,
}));
vi.mock("@/lib/scanner/scansione", () => ({ automatica: m.automatica }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: m.invoke },
    from: () => ({ insert: m.insert }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({}) }));
vi.mock("@/hooks/campo/useCampoAssignments", () => ({
  useCampoAssignments: () => ({ data: [] as never[] }),
}));
vi.mock("@/lib/campo/sync-queue", () => ({ syncQueue: {} }));
const foto = new File(["intera"], "WhatsApp.jpg", { type: "image/jpeg" });
const copia = new File(["copia"], "copia.jpg", { type: "image/jpeg" });
const esito = {
  data: { importo: "12,50", esercente: "Bar demo", tipo: "pasto" },
};
beforeEach(() => {
  vi.clearAllMocks();
  m.offline.mockReturnValue(false);
  m.automatica.mockResolvedValue(copia);
  m.invoke.mockResolvedValue(esito);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:prova");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});
it("smista le foto per ruolo e limita i PDF alla bolla", () => {
  const pdf = new File(["pdf"], "b.pdf", { type: "application/pdf" });
  expect(destinazioni([foto], true)).toEqual({ spesa: true, foto: true });
  expect(destinazioni([foto], false)?.spesa).toBe(false);
  expect(destinazioni([foto, foto], true)?.spesa).toBe(false);
  expect(destinazioni([pdf], true)).toEqual({ spesa: false, foto: false });
  expect(destinazioni(Array(13).fill(foto), true)).toBeNull();
  expect(destinazioni([new File([], "x.jpg")], true)).toBeNull();
  expect(
    destinazioni([new File(["x"], "x.jpg", { type: "text/html" })], true),
  ).toBeNull();
});
it("legge la copia automatica o manuale ma conserva la foto intera", async () => {
  const aggiorna = vi.fn();
  const { result } = renderHook(() =>
    useScannerScontrino("2027-01-01", aggiorna),
  );
  for (const scelta of [undefined, copia, null]) {
    await act(() => result.current.scegli(foto, scelta));
    expect(result.current.foto).toBe(foto);
    expect(m.invoke).toHaveBeenLastCalledWith(
      "campo-scontrino-leggi",
      expect.objectContaining({
        body: {
          mime: "image/jpeg",
          base64: btoa(scelta === null ? "intera" : "copia"),
        },
      }),
    );
    expect(aggiorna).toHaveBeenLastCalledWith(
      expect.objectContaining({ importo: 12.5 }),
    );
  }
  expect(m.automatica).toHaveBeenCalledTimes(1);
});
it("ignora risposte tardive e non chiama l'AI offline", async () => {
  let rispondi!: (v: typeof esito) => void;
  m.invoke.mockReturnValueOnce(
    new Promise((resolve) => {
      rispondi = resolve;
    }),
  );
  const aggiorna = vi.fn();
  const { result } = renderHook(() =>
    useScannerScontrino("2027-01-01", aggiorna),
  );
  let prima!: Promise<void>;
  act(() => {
    prima = result.current.scegli(foto);
  });
  await waitFor(() => expect(m.invoke).toHaveBeenCalledTimes(1));
  m.offline.mockReturnValue(true);
  await act(() => result.current.scegli(copia));
  await act(async () => {
    rispondi(esito);
    await prima;
  });
  expect(result.current.foto).toBe(copia);
  expect(result.current.lettura).toBe("no");
  expect(aggiorna).toHaveBeenLastCalledWith(null);
  expect(m.invoke).toHaveBeenCalledTimes(1);
});
it("accetta la galleria senza attivare OCR del pasto finché non viene richiesto, rispetta le modifiche", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ScontrinoPasto companyId="a" profiloId="p" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Carica lo scontrino del pranzo"));
  const galleria = screen.getByLabelText("Galleria");
  expect(galleria).not.toHaveAttribute("capture");
  fireEvent.change(galleria, { target: { files: [foto] } });
  expect(m.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Leggi con l’AI"));
  fireEvent.change(screen.getByPlaceholderText("8,50"), {
    target: { value: "9,90" },
  });
  await screen.findByDisplayValue("Bar demo");
  expect(screen.getByPlaceholderText("8,50")).toHaveValue("9,90");
  expect(m.insert).not.toHaveBeenCalled();
});
it("una sola lettura della foto condivisa anche in StrictMode, senza invio", async () => {
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <CampoSpese condivisa={foto} />
      </QueryClientProvider>
    </StrictMode>,
  );
  await screen.findByDisplayValue("12,50");
  expect(m.invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Togli la foto"));
  expect(screen.getByPlaceholderText("0,00")).toHaveValue("");
  expect(m.insert).not.toHaveBeenCalled();
});

it("un importo da solo non sceglie carburante o rimborso personale", async () => {
  m.invoke.mockResolvedValueOnce({ data: { importo: "12,50" } });
  render(<QueryClientProvider client={new QueryClient()}><CampoSpese condivisa={foto} /></QueryClientProvider>);
  await screen.findByDisplayValue("12,50");
  expect(screen.getByRole("button", { name: "Scegli la categoria" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Pasto" }));
  expect(screen.getByRole("button", { name: "Scegli come hai pagato" })).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: /carta dell'azienda/ }));
  expect(screen.getByRole("button", { name: /Invia 12,50/ })).toBeEnabled();
  expect(screen.getByText(/Non è previsto un rimborso/)).toBeVisible();
  expect(m.insert).not.toHaveBeenCalled();
});
