import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { PrimaNotaConsulente } from "@/components/personale/PrimaNotaConsulente";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q = { select: () => q, eq: () => q, single: async () => ({ data: { fiscal_code: "TEST" } }) };
  return q;
} } }));
const pdf = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/paghe/pdfBustePaga",()=>({righePerPagina:pdf}));
afterEach(cleanup);

it("rimuove il confronto precedente se il secondo PDF appartiene ad altra azienda",async()=>{
  const righe=["PRIMANOTA","DITTA | 1 | CF TEST | ***GENERALE*** | DATA","Sede | PAGINA | 1","MESE","Settembre 2026",
    "Netto in busta | 900,00","Saldo debito/credito Uniemens | 310,00",
    "TOTALE irpef dovuta del period | 0,00","Totale Ratei del mese | 50,00","Totale Inail del mese | 42,00"];
  pdf.mockResolvedValueOnce([righe]).mockResolvedValueOnce([righe.map(r=>r.replace("CF TEST","CF ALTRO"))]);
  render(<PrimaNotaConsulente companyId="a" anno={2026} mese={9} netti={80000}
    righe={[{id:"1",sezione:"inps",causale:"DM10",codice:"1",ente:null,anno:2026,mese:9,debito:310,credito:0}]} />);
  const carica=()=>fireEvent.change(screen.getByLabelText(/Confronta la prima nota/),{target:{files:[{size:10,arrayBuffer:async()=>new ArrayBuffer(10)}]}});
  carica();
  expect(await screen.findByText(/Importi F24 coerenti/)).toBeTruthy();
  expect(screen.getByText(/Verifica collaboratori/)).toBeTruthy();
  carica();
  expect(await screen.findByRole("alert")).toHaveTextContent(/Azienda o mese/);
  expect(screen.queryByText(/Importi F24 coerenti/)).toBeNull();
});
