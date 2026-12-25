import { beforeEach, describe, expect, it, vi } from "vitest";
import { caricaDocumentiPersona, categoriaDalNome } from "@/lib/personale/documentiNuovaPersona";

const m = vi.hoisted(() => ({ carica: vi.fn(), salva: vi.fn() }));
vi.mock("@/hooks/useHrDocumenti", () => ({ uploadHrFile: m.carica, salvaDocumentoPersona: m.salva }));
const file = (nome: string) => new File(["x"], nome, { type: "application/pdf" });

describe("documenti scelti creando una persona", () => {
  beforeEach(() => { m.carica.mockReset().mockImplementation(async (_a, _p, f: File) => ({ path: `az/p/${f.name}`, name: f.name, leggibilita: "leggibile" })); m.salva.mockReset().mockResolvedValue(undefined); });

  it("riconosce il tipo dal nome del file, e altrimenti non inventa", () => {
    expect(["Contratto_Rossi.pdf", "visita-medica.pdf", "Idoneità.pdf", "Carta identità.jpg", "attestato_ponteggi.pdf", "Patente B.png", "UNILAV.pdf", "IMG_2031.jpg"].map(categoriaDalNome))
      .toEqual(["contratto", "visita_medica", "idoneita", "documento_identita", "corso_sicurezza", "patente", "unilav", "altro"]);
  });

  it("salva scadenza e categoria; se un file non parte, gli altri sì e si sa quale", async () => {
    m.salva.mockRejectedValueOnce(new Error("no"));
    const fuori = await caricaDocumentiPersona("az", "p", [
      { id: "1", file: file("a.pdf"), categoria: "contratto", data_scadenza: "" },
      { id: "2", file: file("b.pdf"), categoria: "visita_medica", data_scadenza: "2027-06-30" },
    ]);
    expect(fuori).toEqual(["a.pdf"]);
    expect(m.salva).toHaveBeenLastCalledWith("az", "p", expect.objectContaining({ id: "2", categoria: "visita_medica", data_scadenza: "2027-06-30", scadenza_tipo: "data", file_path: "az/p/b.pdf" }));
    expect(m.salva.mock.calls[0][2]).toMatchObject({ scadenza_tipo: "da_verificare" });
  });
});
