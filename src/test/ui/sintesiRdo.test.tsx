import { expect, it, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { SintesiOfferte } from "@/components/acquisti/SintesiOfferte";
import { confrontoOfferta, coperturaOfferta } from "@/lib/acquisti/confronto";

it("ordina le sole offerte confrontabili, mostra gli ex aequo e apre il fornitore corretto",()=>{
  const apri=vi.fn();
  const fornitori=[
    ["Gres",90,8],["Rovere",120,2],["Pietra",90,null],["Scaduta",55,1],["Incompleta",10,2],["Incerta",5,0],
  ].map(([nome,costo,tempo]:[string,number,number|null])=>({
    id:nome,suppliers:{name:nome,email:""},status:"risposta",giorni_consegna:tempo,aggancio_da_confermare:nome==="Incerta",
    totale_offerto:costo,validita_offerta:nome==="Scaduta"?"2026-01-01":"2027-01-01",trasporto_tipo:"incluso" as const,
  }));
  const coperture=Object.fromEntries(fornitori.map(f=>[f.id,coperturaOfferta(f.totale_offerto,
    {somma:f.totale_offerto,quotate:f.id==="Incompleta"?1:2,indisponibili:0},2)]));
  const confronti=Object.fromEntries(fornitori.map(f=>[f.id,confrontoOfferta(f,coperture[f.id],2,"2026-12-13")]));
  render(<SintesiOfferte {...{fornitori,confronti,coperture,numero:2,apri}}/>);
  expect(screen.getAllByText("Prezzo minimo")).toHaveLength(2);
  expect(screen.getAllByText("Da verificare")).toHaveLength(3);
  const righe=()=>screen.getAllByRole("button");
  expect(righe()[0]).toHaveTextContent("Gres");
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"tempo"}});
  expect(righe()[0]).toHaveTextContent("Rovere");
  expect(within(righe()[0]).getByText(/\+.*30/)).toBeVisible();
  expect(righe()[2]).toHaveTextContent("Pietra");
  fireEvent.click(righe()[0]);
  expect(apri).toHaveBeenCalledWith("Rovere");
});
