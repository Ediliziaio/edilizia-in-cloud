import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { articoloEsempio } from "@/lib/listino/esempiListino";
import { CompletaProdotto } from "@/components/listino/CompletaProdotto";

const mocks = vi.hoisted(() => ({
  salva: vi.fn(),
  upload: vi.fn(),
  chiudi: vi.fn(),
}));
vi.mock("@/hooks/useFamilyMutations", () => ({
  useFamilyMutations: () => ({ updateFamily: { mutateAsync: mocks.salva } }),
}));
vi.mock("@/hooks/useArticleImageUpload", () => ({
  useArticleImageUpload: () => ({ upload: mocks.upload }),
}));
vi.mock("@/components/listino/ArticlePdfDocumentsSection", () => ({
  ArticlePdfDocumentsSection: ({
    companyId,
    familyId,
  }: {
    companyId: string;
    familyId: string;
  }) => (
    <p>
      {companyId}/{familyId}
    </p>
  ),
}));

beforeEach(() => {
  vi.resetAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  const prodotto = articoloEsempio("cavo", "Cavo FV", {
    company_id: "A",
    updated_at: "2026-01-01",
    custom_field_values: { colore: "nero" },
  });
  render(
    <CompletaProdotto
      prodotto={prodotto}
      campo="descrizione"
      chiudi={mocks.chiudi}
      apri={vi.fn()}
    />,
  );
});
afterEach(cleanup);

it("salva solo i campi modificati, mantenendo gli attributi esistenti e la versione", async () => {
  expect(screen.getByText("A/cavo")).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Facoltativo"), {
    target: { value: "  Cavo da 6 mm²  " },
  });
  fireEvent.click(screen.getByText("Salva testi e foto"));
  await waitFor(() => expect(mocks.chiudi).toHaveBeenCalledOnce());
  expect(mocks.salva).toHaveBeenCalledWith({
    id: "cavo",
    expectedUpdatedAt: "2026-01-01",
    patch: {
      custom_field_values: {
        colore: "nero",
        fv_descrizione_pdf: "Cavo da 6 mm²",
      },
    },
  });
});
it("mantiene la bozza se un altro editor ha modificato il prodotto", async () => {
  mocks.salva.mockRejectedValue(new Error("Conflitto"));
  fireEvent.change(screen.getByLabelText("Descrizione prodotto"), {
    target: { value: "Testo nuovo" },
  });
  fireEvent.click(screen.getByText("Salva testi e foto"));
  expect(await screen.findByText("Conflitto")).toBeTruthy();
  expect(screen.getByDisplayValue("Testo nuovo")).toBeTruthy();
  expect(mocks.chiudi).not.toHaveBeenCalled();
});
it("chiede prima di perdere il testo aprendo la scheda completa", () => {
  fireEvent.change(screen.getByPlaceholderText("Facoltativo"), {
    target: { value: "Bozza" },
  });
  fireEvent.click(screen.getByText("Scheda completa"));
  fireEvent.click(screen.getByText("Continua a modificare"));
  expect(screen.getByDisplayValue("Bozza")).toBeTruthy();
  expect(mocks.salva).not.toHaveBeenCalled();
});

it("collega la nuova foto solo dopo il caricamento della versione separata", async () => {
  const oggetto = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  const revoca = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  try {
    const file = new File(["test"], "modulo.png", { type: "image/png" });
    mocks.upload.mockResolvedValue({ ok: true, url: "/immagini/nuova.png" });
    fireEvent.change(screen.getByLabelText(/Foto · PNG/), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByText("Salva testi e foto"));
    await waitFor(() => expect(mocks.chiudi).toHaveBeenCalledOnce());
    expect(mocks.upload).toHaveBeenCalledWith("cavo", file, true);
    expect(mocks.salva).toHaveBeenCalledWith(
      expect.objectContaining({
        patch: { immagine_url: "/immagini/nuova.png" },
      }),
    );
  } finally {
    oggetto.mockRestore();
    revoca.mockRestore();
  }
});
