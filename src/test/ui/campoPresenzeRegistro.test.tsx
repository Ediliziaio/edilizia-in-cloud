import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { format } from "date-fns";
import CampoPresenze from "@/pages/campo/CampoPresenze";
import { oreBrevi } from "@/lib/campo/numeriItaliani";

const dati = vi.hoisted(() => ({ chiamate: [] as string[], errore: "", ferie: false, azienda:"a", timbra:false, storico:false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user:{id:"u"}, effectiveCompany:{id:dati.azienda}, profile:{company_id:"a"} }) }));
vi.mock("@/hooks/useTimbratura", () => ({ useMyHrProfilo: () => ({ data:{id:"p",employee_id:dati.storico?null:"e"} }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async (name:string,{p_mese}:{p_mese:string}) => {
    dati.chiamate.push(name);
    return { data:{mese:p_mese.slice(0,7),totale_approvate:4,totale_da_approvare:4,
      giorni:[{giorno:p_mese, approvate:4,da_approvare:4,respinte:5,cantieri:["A","B"]}]} };
  },
  from: (name:string) => {
    dati.chiamate.push(name);
    const mese = format(new Date(),"yyyy-MM");
    const q = {select:()=>q,eq:()=>q,or:()=>q,gte:()=>q,lte:()=>q,lt:()=>q,order:()=>q,
      error: dati.errore===name ? new Error("offline") : null,
      data: name==="campo_rapportini" ? [{data_lavoro:mese+"-01",ore_lavorate:8,stato:"inviato"}] :
        dati.timbra && name==="campo_timbrature" ? [{tipo:"entrata",timestamp_evento:mese+"-01T08:00:00+01:00"},{tipo:"uscita",timestamp_evento:mese+"-01T14:15:00+01:00"}] :
        name==="hr_richieste" && dati.ferie ? [{tipo:"ferie",data_inizio:mese+"-02",data_fine:"2099-12-31"}] : []};
    return q;
  }
}}));
afterEach(()=>{cleanup();dati.chiamate.length=0;dati.errore="";dati.ferie=false;dati.timbra=false;dati.azienda="a";dati.storico=false;});
function apri(){
  const qc = new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  render(<QueryClientProvider client={qc}><CampoPresenze/></QueryClientProvider>);
}
it("mostra nel calendario anche le ore inserite dal responsabile, senza rileggere i rapportini per autore", async()=>{
  apri();
  await screen.findByText("A, B");
  expect(dati.chiamate.sort()).toEqual(["campo_mie_ore","campo_timbrature","hr_richieste","hr_timbrature"]);
  expect(screen.getByText("Ore totali").nextElementSibling).toHaveTextContent(oreBrevi(8));
  fireEvent.click(screen.getByRole("button",{name:"Mese successivo"}));
  await waitFor(()=>expect(dati.chiamate.filter(x=>x==="campo_mie_ore")).toHaveLength(2));
});
it("un errore nelle richieste non diventa un falso totale", async()=>{
  dati.errore="hr_richieste";apri();
  await screen.findByText(/Non riesco a caricare le presenze/);
  expect(screen.getByText("Giorni ferie").nextElementSibling).toHaveTextContent("—");
});
it("conta le ferie solo nel mese selezionato", async()=>{
  dati.ferie=true;apri();
  const oggi=new Date();
  const giorni=new Date(oggi.getFullYear(),oggi.getMonth()+1,0).getDate();
  await waitFor(()=>expect(screen.getByText("Giorni ferie").nextElementSibling).toHaveTextContent(String(giorni-1)));
});
it("la giornata timbrata mantiene le 6 ore e 15 senza sommare le 8 del rapporto",async()=>{
  dati.timbra=true;apri();await screen.findByText("A, B");
  expect(screen.getByText("Ore totali").nextElementSibling).toHaveTextContent(oreBrevi(6.25));
});
it("non carica il registro di un profilo diverso dall'azienda attiva",async()=>{
  dati.azienda="altra";apri();
  expect(screen.queryByText("Le mie ore del mese")).toBeNull();
  expect(dati.chiamate).toEqual([]);
});
it("il recupero storico di ore già attribuite non le raddoppia",async()=>{
  dati.storico=true;apri();await screen.findByText("A, B");
  expect(dati.chiamate).toContain("campo_rapportini");
  expect(screen.getByText("Ore totali").nextElementSibling).toHaveTextContent(oreBrevi(8));
});
it("il giorno selezionato evidenzia la riga corrispondente senza sommare le ore respinte", async () => {
  apri();
  const riga = (await screen.findByText("A, B")).closest("li");
  const giorno = screen.getByRole("button", { name: /Presente.*8h/ });
  fireEvent.click(giorno);
  expect(riga).toHaveAttribute("aria-current", "date");
  expect(screen.getByText("A · B")).toBeInTheDocument();
  expect(screen.getAllByText("5h respinte")).toHaveLength(2);
  expect(screen.getByText("Ore totali").nextElementSibling).toHaveTextContent("8h");
  fireEvent.click(giorno);
  expect(riga).not.toHaveAttribute("aria-current");
  expect(screen.queryByText("A · B")).toBeNull();
});
