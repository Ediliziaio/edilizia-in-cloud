import { it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ZoneFoto, useRenderHistory } from "@/components/render/ZoneFoto";
import { joinRenderQuote } from "@/lib/render/renderPdf";
import { PDFDocument } from "pdf-lib";
import type { RenderBox } from "../../../shared/render-quality/regions";
function Probe() {
  const [zones, set, , history] = useRenderHistory<RenderBox[]>([]);
  return (
    <>
      <ZoneFoto
        url="/test.webp"
        zones={zones}
        onChange={set}
        history={history}
        disabled={false}
      />
      <output>{JSON.stringify(zones)}</output>
    </>
  );
}
it("seleziona da tastiera, annulla e ripristina una zona protetta", () => {
  const ui = render(<Probe />);
  fireEvent.click(screen.getByText(/Zone sulla foto/));
  fireEvent.click(screen.getByText("Conserva"));
  const area = screen.getByRole("button", {
    name: "Seleziona un angolo della zona",
  });
  fireEvent.click(area);
  fireEvent.keyDown(area, { key: "ArrowRight" });
  fireEvent.keyDown(area, { key: "ArrowDown" });
  fireEvent.click(area);
  const result = () =>
    JSON.parse(ui.container.querySelector("output")!.textContent!);
  expect(result()).toEqual([
    { kind: "keep", x: 50, y: 50, right: 55, bottom: 55 },
  ]);
  fireEvent.click(screen.getByText("Annulla modifica"));
  expect(result()).toEqual([]);
  fireEvent.click(screen.getByText("Ripristina"));
  expect(result()).toHaveLength(1);
  ui.unmount();
});
it("unisce render e preventivo conservando ordine e dimensioni delle pagine", async () => {
  const render = await PDFDocument.create();
  render.addPage([600, 400]);
  const quote = await PDFDocument.create();
  quote.addPage([365, 690]);
  quote.addPage([380, 690]);
  const file = {
    arrayBuffer: async () => new Uint8Array(await quote.save()).buffer,
    size: 1500,
  } as File;
  const source = new Uint8Array(await render.save()).buffer;
  const merged = await PDFDocument.load(await joinRenderQuote(source, file));
  expect(merged.getPages().map((p) => p.getWidth())).toEqual([600, 365, 380]);
  await expect(
    joinRenderQuote(source, { size: 21000000 } as File),
  ).rejects.toThrow("20 MB");
});
