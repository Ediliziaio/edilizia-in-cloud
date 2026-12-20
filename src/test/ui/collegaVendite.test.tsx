import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Anteprima } from "@/components/orders/generali/piano/CollegaVendite";
import { proposteVendite } from "@/lib/orders/generali/collegaVendite";

vi.mock("@/hooks/useGeneralePiano", () => ({}));
vi.mock("@/hooks/useGeneraleUnita", () => ({}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ intlCampo: () => "it-IT", useT: () => (s: string) => s }));
afterEach(cleanup);

function esempio(n: number) {
  const voci = Array.from({length:n}, (_,i) => ({
    id: String(i+1), descrizione: "Unità "+(i+1), tipo:"ricavo" as const, categoria:"vendite" as const,
    figliaId:null as string | null, importo:n===10 ? 448000 : i%2 ? 430000 : 450000,
  }));
  const unita = voci.map((v,i) => ({orderId:"u"+v.id, sigla:v.descrizione, codice:v.id,
    listino:n===10 ? 448000 : i===0 ? 450000 : 430000, scheda:true, divisaIl:null as string | null}));
  return { voci, unita };
}

it.each([8,10])("anteprima su %i voci, nessun invio prima della conferma", n => {
  const {voci,unita}=esempio(n);
  const conferma=vi.fn();
  render(<Anteprima modello={proposteVendite(voci,unita.reverse())} chiudi={vi.fn()} occupato={false} conferma={conferma}/>);
  expect(screen.getByRole("status").textContent).toContain(n===8?"60.000,00":"0,00");
  fireEvent.click(screen.getByText(/^Anteprima/));
  expect(conferma).not.toHaveBeenCalled();
  expect(screen.queryAllByRole("combobox")).toHaveLength(0);
  const invia = screen.getByRole("button",{name:/^Conferma collegamenti/});
  fireEvent.click(invia);
  expect(conferma).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(invia);
  expect(conferma).toHaveBeenCalledTimes(1);
  const righe=conferma.mock.calls[0][0];
  expect(righe).toHaveLength(n);
  expect(righe[2]).toMatchObject({voce:"3",figlia:"u3",piano:n===8?450000:448000,listino:n===8?430000:448000});
});
it("esclude righe, torna indietro e annulla senza scrivere",()=>{
  const {voci,unita}=esempio(8);
  const conferma=vi.fn(), chiudi=vi.fn();
  render(<Anteprima modello={proposteVendite(voci,unita)} chiudi={chiudi} occupato={false} conferma={conferma}/>);
  fireEvent.change(screen.getByLabelText("Unità 3"),{target:{value:""}});
  expect(screen.getByRole("status").textContent).toContain("40.000,00");
  fireEvent.click(screen.getByText(/^Anteprima · 7/));
  fireEvent.click(screen.getByText("Indietro"));
  fireEvent.click(screen.getByText("Annulla"));
  expect(chiudi).toHaveBeenCalledOnce();
  expect(conferma).not.toHaveBeenCalled();
});
it("evita omonimie, unità divise e collegamenti preesistenti",()=>{
  const {voci,unita}=esempio(8);
  const m=proposteVendite([...voci,{...voci[1],id:"doppia"},{...voci[2],id:"altra",figliaId:"u3"}],
    [...unita.map(u=>u.orderId==="u4"?{...u,divisaIl:"2026-01-01"}:u),{...unita[0],orderId:"duplicata"}]);
  expect(Object.keys(m.iniziali)).toEqual(["5","6","7","8"]);
});
