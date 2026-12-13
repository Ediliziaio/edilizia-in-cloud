import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import RenderCasaDialog from "@/components/planimetrie/editor/RenderCasaDialog";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";

const m = vi.hoisted(()=>({
  genera: vi.fn(async()=>new Blob(["render"])),
  salva: vi.fn().mockResolvedValue(undefined),
  leggi: vi.fn(async()=>[] as {id:string;render:Blob;anteprima:Blob}[]),
}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"demo"}));
vi.mock("@/lib/planimetrie/renderFotorealisticoLocale",()=>({
  costoVistaFotorealistica:()=>1,descrizioneMotoreFotorealistico:()=>"test",renderFotorealisticoLocale:m.genera,
}));
vi.mock("@/lib/planimetrie/renderVisitaArchivio",()=>({leggiRenderVisita:m.leggi,salvaRenderVisita:m.salva}));
vi.mock("@/components/planimetrie/tred/fotogramma",()=>({catturaFotogramma:vi.fn(),catturaVistaProgetto:async()=>new Blob(["3D"])}));
vi.mock("@/components/planimetrie/tred/ConfrontoRender3D",()=>({ConfrontoRender3D:({errore}:{errore?:string})=><span>{errore}</span>}));
vi.mock("@/components/planimetrie/tred/DettagliRenderStanza",()=>({DettagliRenderStanza:():null=>null}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
const dialogo=()=>render(<RenderCasaDialog documento={bilocale as unknown as Planimetria} vista="fatto" modo="foto:render" archivio={{planimetriaId:"p",versione:1,ambito:"fatto",serie:"stanze"}} onChiudi={()=>{}}/>);
it("conteggia solo le panoramiche mancanti e non genera prima della conferma",async()=>{
  m.leggi.mockResolvedValueOnce(["esterno","altro"].map(id=>({id,render:new Blob(),anteprima:new Blob()})));
  dialogo();
  fireEvent.click(await screen.findByText("Solo panoramiche"));
  const avvia=await screen.findByRole("button",{name:/Genera viste · 2 · 2 crediti/});
  expect(m.genera).not.toHaveBeenCalled();
  fireEvent.click(avvia);
  await waitFor(()=>expect(m.salva).toHaveBeenCalledTimes(2));
  expect(m.genera).toHaveBeenCalledTimes(2);
  expect(m.salva.mock.calls.map(c=>c[1].id.split("/")[0])).toEqual(["piano","spaccato"]);
});
it("ripete soltanto la vista fallita",async()=>{
  m.genera.mockRejectedValueOnce(Error("offline"));
  dialogo();
  fireEvent.click(await screen.findByText("Solo panoramiche"));
  fireEvent.click(await screen.findByRole("button",{name:/Genera viste · 3/}));
  fireEvent.click(await screen.findByRole("button",{name:/Genera viste · 1/}));
  await waitFor(()=>expect(m.salva).toHaveBeenCalledTimes(3));
  expect(m.genera).toHaveBeenCalledTimes(4);
});
