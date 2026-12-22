import { forwardRef } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Anteprima3DEditor } from "@/components/planimetrie/editor/Anteprima3DEditor";
import type { Selezione } from "@/components/planimetrie/editor/TelaPlanimetria";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";

vi.mock("@/components/planimetrie/Vista3DPigra", () => ({ Vista3DPigra: forwardRef<HTMLDivElement>((_p, ref) => <div ref={ref}>3D</div>) }));
afterEach(cleanup);

const apri = (selezione: Selezione, vista: "fatto" | "progetto" = "progetto") => {
  const documento = piantaCollaudoConVariante();
  const variante = documento.livelli[0].proposte[0];
  variante.locali.push({ ...variante.locali[0], id: "nuova", nome: "Studio" });
  const { container } = render(<Anteprima3DEditor documento={documento} livelloId="pt" propostaId="A" vista={vista} fase="corrente"
    selezione={selezione} comandoPianta={null} onChiudi={vi.fn()} />);
  return container.querySelector("footer")!;
};

it.each<[string, Selezione]>([["la porta", { tipo: "apertura", id: "pn" }], ["la parete", { tipo: "muro", id: "n1" }], ["la stanza", { tipo: "locale", id: "nuova" }]])(
  "%s che nasce col progetto è «Di progetto», non «Rilevata»", (_nome, selezione) => {
    const piede = apri(selezione);
    expect(piede).toHaveTextContent("Di progetto");
    expect(piede).not.toHaveTextContent("Rilevata");
  });
it("quello che c'è già conserva l'origine della misura, anche guardando il progetto", () => {
  expect(apri({ tipo: "locale", id: "l1" })).not.toHaveTextContent("Di progetto");
  cleanup();
  expect(apri({ tipo: "muro", id: "t1" }, "fatto")).not.toHaveTextContent("Di progetto");
});
