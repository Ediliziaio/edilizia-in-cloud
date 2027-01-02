import { StrictMode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import CampoCondividi from "@/pages/campo/CampoCondividi";

const m = vi.hoisted(() => ({
  ricevi: vi.fn(),
  upload: vi.fn(),
  interno: true,
}));
vi.mock("@/lib/campo/condivisione", async (orig) => ({
  ...(await orig<typeof import("@/lib/campo/condivisione")>()),
  riceviCondivisione: m.ricevi,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u" }, profile: { company_id: "a" } }),
}));
vi.mock("@/hooks/useIsCampo", () => ({
  useIsCampo: () => ({ isOperaio: m.interno }),
}));
vi.mock("@/hooks/campo/useCampoAssignments", () => ({
  useCampoAssignments: () => ({
    data: [{ order_id: "1", order: { order_code: "Demo" } }],
  }),
}));
vi.mock("@/hooks/useFotoCantiere", () => ({
  useFotoCantiere: () => ({ upload: m.upload, isUploading: false }),
}));
vi.mock("@/pages/campo/CampoSpese", () => ({
  default: ({ condivisa }: { condivisa: File }) => (
    <p>Spesa {condivisa.name}</p>
  ),
}));
vi.mock("@/pages/campo/CampoDDT", () => ({
  default: ({ condivisi }: { condivisi: File[] }) => (
    <p>Bolla {condivisi.length}</p>
  ),
}));
const foto = new File(["f"], "WA.jpg", { type: "image/jpeg" });
function mostra() {
  render(
    <StrictMode>
      <MemoryRouter initialEntries={["/campo/condividi#prova"]}>
        <CampoCondividi />
      </MemoryRouter>
    </StrictMode>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  m.interno = true;
  m.ricevi.mockResolvedValue([foto]);
});
it("attende la scelta e passa alla spesa una volta sola", async () => {
  mostra();
  fireEvent.click(await screen.findByText(/Scontrino ·/));
  expect(await screen.findByText("Spesa WA.jpg")).toBeVisible();
  expect(m.ricevi).toHaveBeenCalledTimes(1);
  expect(m.upload).not.toHaveBeenCalled();
});
it("il subappaltatore può aprire la bolla ma non le spese", async () => {
  m.interno = false;
  mostra();
  const bolla = await screen.findByText("Bolla o DDT");
  expect(screen.queryByText(/Scontrino ·/)).toBeNull();
  fireEvent.click(bolla);
  expect(await screen.findByText("Bolla 1")).toBeVisible();
});
it("non carica in cantiere prima della conferma e ritenta solo le foto mancanti", async () => {
  m.ricevi.mockResolvedValue([foto, foto]);
  m.upload.mockResolvedValue({ mancanti: [foto] });
  mostra();
  fireEvent.click(await screen.findByText("Foto di cantiere"));
  expect(screen.getByText("Carica foto (2)")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Cantiere"), {
    target: { value: "1" },
  });
  expect(m.upload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Carica foto (2)"));
  await waitFor(() =>
    expect(m.upload).toHaveBeenCalledWith(
      expect.objectContaining({ ricevute: true, files: [foto, foto] }),
    ),
  );
  expect(await screen.findByText("Carica foto (1)")).toBeEnabled();
});
it("se il worker ha perso gli allegati propone la galleria", async () => {
  m.ricevi.mockResolvedValue([]);
  mostra();
  expect(await screen.findByRole("alert")).toHaveTextContent("galleria");
  expect(m.upload).not.toHaveBeenCalled();
});
