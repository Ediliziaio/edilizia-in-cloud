import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { FaseCommerciale } from "@/components/marketing/preventivi/FaseCommerciale";

const db = vi.hoisted(() => ({
  select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
  range: vi.fn(), insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
  single: vi.fn().mockResolvedValue({ error: null }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({user:{id:"u"}}) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({useT: () => (s:string, v?:Record<string,string>) => v ? s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "") : s}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{from:(table:string) => {
  expect(table).toBe("preventivi_fasi");
  return db;
}}}));

afterEach(cleanup);

const menu = () => screen.getByRole("button", { name: /^Stato commerciale/ });
/** Apre il menu e sceglie la fase: prima si aspetta che la lettura sia finita. */
async function scegli(nome: string) {
  await waitFor(() => expect(menu()).toBeEnabled());
  fireEvent.keyDown(menu(), { key: "Enter" });
  const voce = await screen.findByRole("menuitem", { name: nome });
  await waitFor(() => expect(voce).not.toHaveAttribute("aria-disabled", "true"));
  fireEvent.click(voce);
}

it.each([true,false])("registra la consegna e passa in trattativa (computo=%s)", async (computo) => {
  vi.clearAllMocks();
  db.range.mockResolvedValueOnce({data:[]})
    .mockResolvedValueOnce({data:[{documento_id:"d",fase:"inviato"}]})
    .mockResolvedValue({data:[{documento_id:"d",fase:"trattativa"}]});
  render(<QueryClientProvider client={new QueryClient()}>
    <FaseCommerciale companyId="a" computo={computo} id="d" status="bozza" />
  </QueryClientProvider>);
  await scegli("Inviato al cliente");
  await waitFor(() => expect(menu()).toHaveAccessibleName(/Inviato al cliente/));
  expect(db.insert).toHaveBeenCalledWith({company_id:"a",computo_id:computo ? "d" : null,quote_id:computo ? null : "d",fase:"inviato"});
  await scegli("In trattativa");
  await waitFor(() => expect(menu()).toHaveAccessibleName(/In trattativa/));
  expect(db.update).toHaveBeenCalledWith({fase:"trattativa"});
  expect(db.eq).toHaveBeenCalledWith("fase","inviato");
});

it.each(["sr","fv","rst","bagni","tetti","clm","ele","idr","pav","pis"] as const)(
  "registra la fase direttamente sul progetto %s senza generare una copia di firma", async modulo => {
    vi.clearAllMocks();
    db.range.mockResolvedValueOnce({data:[]}).mockResolvedValue({data:[{documento_id:"p",fase:"attesa"}]});
    render(<QueryClientProvider client={new QueryClient()}>
      <FaseCommerciale companyId="a" modulo={modulo} id="p" status="bozza" />
    </QueryClientProvider>);
    await scegli("In attesa di risposta");
    await waitFor(() => expect(menu()).toHaveAccessibleName(/In attesa di risposta/));
    expect(db.insert).toHaveBeenCalledWith({company_id:"a",computo_id:null,quote_id:null,[modulo+"_id"]:"p",fase:"attesa"});
  },
);
