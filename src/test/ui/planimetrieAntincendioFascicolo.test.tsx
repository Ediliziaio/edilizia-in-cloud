import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UrbanisticaDialog } from "@/components/planimetrie/UrbanisticaDialog";
import { caricaElaboratoUrbanistico } from "@/lib/planimetrie/fontiUrbanistiche";
import { nuovoFascicoloUrbanistico, urbanisticaValida } from "../../../shared/planimetrie/urbanistica";
import { nuovaPlanimetria } from "../../../shared/planimetrie/modello";

const upload = vi.hoisted(() => vi.fn().mockResolvedValue({error:null}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{storage:{from:()=>({upload})}}}));
const salva = vi.hoisted(() => vi.fn().mockResolvedValue(2));
vi.mock("@/lib/planimetrie/archivio", () => ({ useSalvaVersionePlanimetria: () => ({ mutateAsync: salva }) }));

it("salva i dati antincendio sullo stato di fatto e li rilegge dalla nuova versione", async () => {
  const props = { planimetriaId:"pianta", companyId:"azienda", versione:1, solaLettura:false, apriEsodo:true, onChiudi:vi.fn() };
  const apri = (documento: ReturnType<typeof nuovaPlanimetria>, versione:number) => render(
    <MemoryRouter><UrbanisticaDialog {...props} documento={documento} versione={versione}/></MemoryRouter>);
  const prima = apri(nuovaPlanimetria(),1);
  fireEvent.change(screen.getByLabelText("Altezza antincendio (m)"),{target:{value:"12.5"}});
  fireEvent.change(screen.getByLabelText("Autorimessa coperta complessiva (m²)"),{target:{value:"0"}});
  fireEvent.click(screen.getByRole("button",{name:"Salva dati antincendio"}));
  await waitFor(()=>expect(props.onChiudi).toHaveBeenCalledOnce());
  const payload = salva.mock.calls[0][0];
  expect(payload.documento.urbanistica.intervento).toBeUndefined();
  expect(payload.versioneAttesa).toBe(1);
  expect(payload.documento.urbanistica.antincendio).toEqual({altezzaAntincendio:12.5,autorimessaCoperta:0});
  prima.unmount();
  apri(JSON.parse(JSON.stringify(payload.documento)),2);
  expect(screen.getByLabelText("Altezza antincendio (m)")).toHaveValue(12.5);
  expect(screen.getByLabelText("Autorimessa coperta complessiva (m²)")).toHaveValue(0);
});

it.each([["image/jpeg","jpg"],["image/png","png"],["application/pdf","pdf"]])("collega %s conservando file, formato e percorso dell’azienda",async(mime,ext)=>{
  const file = new File(["prova"],"Tavola."+ext,{type:mime});
  const allegato = await caricaElaboratoUrbanistico("azienda","pianta",file);
  expect(allegato.percorso).toMatch(new RegExp("^azienda/urbanistica/pianta/[^/]+\\."+ext+"$"));
  expect(upload).toHaveBeenCalledWith(allegato.percorso,file,{contentType:mime,upsert:false});
  const dati = nuovoFascicoloUrbanistico();
  dati.fonti.push({id:"fonte",titolo:"Tavola",ente:"Studio",acquisitaIl:"2026-11-28",tipo:"tavola",stato:"da_verificare",allegato});
  expect(urbanisticaValida(dati)).toBe(true);
});
