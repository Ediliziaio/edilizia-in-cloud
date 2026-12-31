import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FileScelto, RigaFile } from "@/components/shared/caricamento/FileCaricamento";
import { haMiniatura, tipoFile } from "@/components/shared/caricamento/tipoFile";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("riconosce il tipo dal nome, anche senza estensione o con più punti", () => {
  expect(tipoFile("Contratto.firmato.PDF")).toEqual({ sigla: "PDF", colore: "bg-red-600" });
  expect(tipoFile("computo.xlsx").sigla).toBe("XLSX");
  expect(tipoFile("facciata.jpeg").sigla).toBe("JPG");
  expect(tipoFile("fattura.xml.p7m").sigla).toBe("P7M");
  expect(tipoFile("LEGGIMI").sigla).toBe("FILE");
});

it("fa la miniatura solo delle foto che il browser sa mostrare", () => {
  expect(haMiniatura(new File(["x"], "a.jpg", { type: "image/jpeg" }))).toBe(true);
  expect(haMiniatura(new File(["x"], "a.heic", { type: "image/heic" }))).toBe(false);
  expect(haMiniatura(new File(["x"], "a.pdf", { type: "application/pdf" }))).toBe(false);
});

it("la sigla resta decorativa: si legge solo il nome del file", () => {
  render(<FileScelto nome="POS.pdf" dettaglio="2 MB"><button>Togli</button></FileScelto>);
  expect(screen.getByText("POS.pdf")).toBeInTheDocument();
  expect(screen.queryByText("PDF")).toBeNull();
  expect(screen.getByRole("button", { name: "Togli" })).toBeInTheDocument();
});

it("la barra c'è solo durante il caricamento, e senza misura non dichiara una percentuale", () => {
  const { rerender } = render(<RigaFile nome="POS.pdf" stato="attesa" percentuale={null} etichettaBarra="Caricamento POS.pdf" />);
  expect(screen.queryByRole("progressbar")).toBeNull();
  rerender(<RigaFile nome="POS.pdf" stato="caricamento" percentuale={45} etichettaBarra="Caricamento POS.pdf" />);
  expect(screen.getByRole("progressbar", { name: "Caricamento POS.pdf" })).toHaveAttribute("aria-valuenow", "45");
  rerender(<RigaFile nome="POS.pdf" stato="caricamento" percentuale={null} etichettaBarra="Caricamento POS.pdf" />);
  expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
  rerender(<RigaFile nome="POS.pdf" stato="errore" dettaglio="Connessione interrotta" />);
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByText("Connessione interrotta")).toBeInTheDocument();
});

it("libera la memoria della miniatura quando la riga sparisce", () => {
  const revoca = vi.fn();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:foto", revokeObjectURL: revoca }));
  const { unmount } = render(<RigaFile nome="a.jpg" file={new File(["x"], "a.jpg", { type: "image/jpeg" })} stato="attesa" />);
  unmount();
  expect(revoca).toHaveBeenCalledWith("blob:foto");
});

it("chi decide il proprio cursore o la propria spaziatura vince sull'aspetto comune", () => {
  expect(areaCaricamento(false, "cursor-default p-3")).not.toContain("cursor-pointer");
  expect(areaCaricamento(true)).toContain("area-caricamento-sopra");
  expect(areaCaricamento(false)).not.toContain("area-caricamento-sopra");
});
