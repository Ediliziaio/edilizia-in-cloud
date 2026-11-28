import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { ConfrontoImpiantiStudio } from "@/components/planimetrie/ConfrontoImpiantiStudio";
import type { RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import { StudioImmobiliare } from "@/components/planimetrie/StudioImmobiliare";
import { preparaComputoPlanimetria } from "@/lib/planimetrie/computoPlanimetriaExport";

const stato = vi.hoisted(() => ({ salva:vi.fn(),puoPrezzi:true }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany:{id:"azienda"},user:{id:"test"} }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditPreventivi:true, canViewPreventivi:stato.puoPrezzi }) }));
vi.mock("@tanstack/react-query", async original => ({ ...await original<typeof import("@tanstack/react-query")>(), useQuery:()=>({}) }));
vi.mock("@/lib/planimetrie/fontiPrezzi", () => ({ useFontiPrezzi:()=>({ fonti:{listino:[] as never[],prezzario:{}},pronte:true }) }));
vi.mock("@/lib/planimetrie/archivio", () => ({ useSalvaVersionePlanimetria:()=>({ mutateAsync:stato.salva }),useVersionePlanimetria:()=>({}),useVersioniPlanimetria:()=>({}) }));
vi.mock("@/components/planimetrie/TavolaInterattiva", () => ({ TavolaInterattiva:() => null as null }));
vi.mock("@/components/planimetrie/FabbisognoMateriali", () => ({ FabbisognoMateriali:() => null as null }));
vi.mock("@/components/planimetrie/CorreggiPrezzoLavorazione", () => ({ CorreggiPrezzoLavorazione:() => null as null }));
vi.mock("@/components/planimetrie/AccessiProposta", () => ({ AccessiProposta:()=>null as null }));
vi.mock("@/components/planimetrie/PrevisioneLavori", () => ({ PrevisioneLavori:()=>null as null }));
vi.mock("@/components/ristrutturazione/ComputoEditor/AddVocePicker", () => ({
  default: ({onPick}:{onPick:(v:object[])=>void})=> <button onClick={()=>onPick([{sourceUnit:"m",prezzo_unitario:12.8,fonte:"Listino aziendale",codice_tariffa:"EL-22"}])}>Tariffa EL-22</button>,
}));

afterEach(()=>{ cleanup(); stato.salva.mockReset(); stato.puoPrezzi=true; });
function apri(scrive=true) {
  const doc = structuredClone(trilocale) as unknown as Planimetria;
  const liv = doc.livelli[0], p = liv.proposte[0];
  liv.riscontroScala = {stato:"da_verificare"}; liv.fatto.elementi=[];
  p.elementi = (["inverter","quadro_elettrico"] as const).map((tipo,i)=>({id:"el"+i,tipo,posizione:{x:150+i*50,y:180},larghezza:50,profondita:40,rotazione:0,stato:"nuovo",etichetta:tipo,origine:"rilevata"}));
  const fine=vi.fn();
  render(<MemoryRouter><StudioImmobiliare documento={doc} companyId="azienda" planimetriaId="edificio" versione={3} livelloId={liv.id} orderId={null} onVarianteSalvata={scrive?fine:undefined}/></MemoryRouter>);
  const btn = screen.queryByRole("button",{name:/Completa voce · Linea AC/,hidden:true});
  return {btn,doc,liv,p,fine};
}
it("dal computo verifica la fonte, sceglie una tariffa e salva la nuova versione senza sovrascrivere",async()=>{
  const { btn,liv,p,fine }=apri();
  fireEvent.click(btn!);
  const d=within(screen.getByRole("dialog"));
  expect(d.getByText(/Lettura grafica indicativa/)).toBeVisible();
  expect(d.getByRole("link",{name:"Verifica nell’editor"})).toHaveAttribute("href",expect.stringContaining("ambito=progetto"));
  fireEvent.change(d.getByLabelText(/Lunghezza rilevata/),{target:{value:"5,5"}});
  fireEvent.click(d.getByRole("button",{name:"Salva nuova versione"}));
  expect(d.getByRole("alert")).toHaveTextContent("come l’hai verificata");
  fireEvent.change(d.getByLabelText("Fonte e motivo della misura"),{target:{value:"Percorso misurato in cantiere"}});
  fireEvent.click(d.getByRole("button",{name:"Scegli dal listino"}));
  fireEvent.click(await d.findByRole("button",{name:"Tariffa EL-22"}));
  stato.salva.mockRejectedValueOnce(new Error("Versione modificata da un collega")).mockResolvedValueOnce(4);
  fireEvent.click(d.getByRole("button",{name:"Salva nuova versione"}));
  expect(await d.findByText("Versione modificata da un collega")).toBeVisible();
  expect(fine).not.toHaveBeenCalled();
  expect(d.getByLabelText(/Lunghezza rilevata/)).toHaveValue("5,5");
  fireEvent.click(d.getByRole("button",{name:"Salva nuova versione"}));
  await waitFor(()=>expect(fine).toHaveBeenCalledWith("progetto:"+p.id,liv.id,4));
  const salvato=stato.salva.mock.calls[1][0];
  expect(salvato.versioneAttesa).toBe(3);
  expect(preparaComputoPlanimetria(salvato.documento,{varianteId:p.id,versione:4,includiPrezzi:true}).totale).toBe(70.4);
});
it("permette un riscontro senza accesso agli importi e nasconde il comando in sola lettura",()=>{
  stato.puoPrezzi=false;
  const {btn}=apri();
  fireEvent.click(btn!);
  expect(screen.queryByLabelText(/Prezzo per questa proposta/)).toBeNull();
  expect(screen.queryByText("Importo delle voci valorizzate")).toBeNull();
  cleanup();
  expect(apri(false).btn).toBeNull();
});


it("confronta i prezzi assegnati ai diversi generatori e le quantità ancora aperte senza presentarle come zero", () => {
  const r: RigaStudio = { id:"pdc", livelloId:"p0", piano:"PT", fase:"Impianti di riscaldamento", descrizione:"Pompa di calore", gruppo:"Impianti del piano", unita:"cad", quantita:1, criterio:"Apparecchio disegnato", stimata:false, prezzo:{importo:2800,unita:"cad",fonte:"Preventivo fornitore",tariffa:""} };
  const tubo: RigaStudio = {...r,id:"tubi",descrizione:"Tubazioni",unita:"m",quantita:null,prezzo:undefined};
  const altro: RigaStudio = {...r,id:"caldaia",descrizione:"Caldaia",prezzo:undefined};
  const {rerender} = render(<ConfrontoImpiantiStudio prima={[r,tubo]} dopo={[altro]} nomePrima="PDC" nomeDopo="Caldaia" prezzi/>);
  const details = screen.getByText("Confronto impianti delle varianti").closest("details")!;
  fireEvent.click(details.querySelector("summary")!);
  const table=within(screen.getByRole("table"));
  expect(table.getByRole("rowheader",{name:"Pompa di calore"}).closest("tr")).toHaveTextContent(/2[.]?800,00.*Assente/);
  expect(table.getByRole("rowheader",{name:"Caldaia"}).closest("tr")).toHaveTextContent(/Assente.*Da quotare/);
  expect(table.getByRole("rowheader",{name:"Tubazioni"}).closest("tr")).toHaveTextContent("Da quantificare");
  rerender(<ConfrontoImpiantiStudio prima={[r,tubo]} dopo={[altro]} nomePrima="PDC" nomeDopo="Caldaia" prezzi={false}/>);
  expect(screen.getByRole("table")).not.toHaveTextContent(/2[.]?800,00|Da quotare/);
});
