import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { VerificaTavola } from "@/components/planimetrie/VerificaTavola";
import type { Planimetria } from "../../../shared/planimetrie/modello";

const salva = vi.hoisted(()=>vi.fn().mockResolvedValue(5));
vi.mock("@/lib/planimetrie/archivio",()=>({useSalvaVersionePlanimetria:()=>({mutateAsync:salva})}));
function Posizione() {
  const {search}=useLocation();
  return <output aria-label="Indirizzo della tavola">{search}</output>;
}

it("mantiene il rilievo dopo Applica e riapre la stessa apertura sulla versione salvata",async()=>{
  const documento:Planimetria=JSON.parse(readFileSync("shared/planimetrie/esempi/trilocale.json","utf8"));
  const scelta=documento.livelli[0].fatto.aperture.find(a=>a.tipo==="finestra")!;
  const apri=(doc:Planimetria,path:string,versione:number)=>render(<MemoryRouter initialEntries={[path]}>
    <VerificaTavola documento={doc} livello={doc.livelli[0]} ambito="fatto" planimetriaId="pianta"
      versione={versione} sovrapponibile={false} puoScrivere aperturaIniziale={scelta.id}/><Posizione/>
  </MemoryRouter>);
  const tavola=apri(documento,"/?versione=4&sezione=verifica",4);
  const campo=()=>screen.getByLabelText("Superficie apribile (m²)");
  fireEvent.change(campo(),{target:{value:"0,75"}});
  fireEvent.click(screen.getByLabelText("Ho verificato le misure"));
  fireEvent.click(screen.getByRole("button",{name:"Applica alla tavola"}));
  expect(campo()).toHaveValue("0,75");
  fireEvent.click(screen.getByRole("button",{name:"Salva correzioni"}));
  await waitFor(()=>expect(screen.getByLabelText("Indirizzo della tavola")).toHaveTextContent("apertura="+scelta.id));
  const path=screen.getByLabelText("Indirizzo della tavola").textContent!;
  expect(path).not.toContain("versione=");
  tavola.unmount();
  apri(JSON.parse(JSON.stringify(salva.mock.calls[0][0].documento)),path,5);
  expect(campo()).toHaveValue("0,75");
});

it("applica in blocco solo le quote dei vani esaminati senza inventare luce o superficie",async()=>{
  const documento:Planimetria=JSON.parse(readFileSync("shared/planimetrie/esempi/trilocale.json","utf8"));
  const stato=documento.livelli[0].fatto;
  stato.aperture.forEach(a=>{a.origine="stimata";a.origineMisure=undefined;});
  render(<MemoryRouter><VerificaTavola documento={documento} livello={documento.livelli[0]} ambito="fatto"
    planimetriaId="pianta" versione={4} sovrapponibile={false} puoScrivere/></MemoryRouter>);
  fireEvent.click(screen.getByText("Conferma più vani dal rilievo"));
  fireEvent.click(screen.getByRole("button",{name:/Ho verificato le misure di questi/}));
  fireEvent.click(screen.getByRole("button",{name:"Salva correzioni"}));
  await waitFor(()=>expect(salva).toHaveBeenCalled());
  const d:Planimetria=salva.mock.lastCall![0].documento;
  expect(d.livelli[0].fatto.aperture.every(a=>a.origineMisure?.larghezza==="rilevata")).toBe(true);
  expect(d.livelli[0].fatto.aperture.some(a=>a.superficieApribileMq!==undefined || a.luceNettaCm!==undefined)).toBe(false);
});
