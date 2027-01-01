import { fireEvent, render, screen } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import { RegolaFoto } from "@/components/ddt/RegolaFoto";
import { manuale } from "@/lib/scanner/scansione";
vi.mock("@/lib/scanner/scansione", () => ({
  anteprima: vi.fn(async () => ({
    url: "data:image/jpeg;base64,QQ==",
    angoli: null,
  })),
  manuale: vi.fn(
    async () => new File(["foto"], "scansione.jpg", { type: "image/jpeg" }),
  ),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("permette la correzione con tastiera, mostra l'anteprima e richiede conferma", async () => {
  vi.stubGlobal("createImageBitmap", vi.fn());
  const revoke = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = () => "blob:foto";
      static revokeObjectURL = revoke;
    },
  );
  const scegli = vi.fn(),
    file = new File(["x"], "bolla.jpg", { type: "image/jpeg" });
  render(<RegolaFoto scegli={scegli} file={file} />);
  fireEvent.click(screen.getByRole("button", { name: /Regola foto/ }));
  fireEvent.keyDown(await screen.findByLabelText("Angolo 1"), {
    key: "ArrowRight",
  });
  fireEvent.click(screen.getByLabelText("Attenua le ombre"));
  fireEvent.click(screen.getByText("Anteprima"));
  await screen.findByAltText("Anteprima della scansione");
  expect(vi.mocked(manuale).mock.calls[0][1][0].x).toBe(0.01);
  expect(vi.mocked(manuale).mock.calls[0][2]).toBe(true);
  expect(scegli).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Usa scansione"));
  expect(scegli).toHaveBeenCalledWith(
    expect.objectContaining({ name: "scansione.jpg" }),
  );
  expect(revoke).toHaveBeenCalledWith("blob:foto");
});
