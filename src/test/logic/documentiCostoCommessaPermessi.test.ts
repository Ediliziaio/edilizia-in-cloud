import { expect, it, vi } from "vitest";
import { useDocumentiCostoCommessa } from "@/hooks/useDocumentiCostoCommessa";

const stato = vi.hoisted(() => ({
  permessi: {} as Record<string, unknown>,
  letture: vi.fn(),
  colonne: [] as string[],
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.permessi }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: {id:"azienda"}, user: {id:"utente"} }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: (opts: unknown) => opts }));
vi.mock("@/hooks/useSupplierPayments", () => ({
  allPaymentRows: (leggi: (a:number,b:number) => unknown) => leggi(0, 100),
}));
vi.mock("@/lib/orders/quoteCostoCommessa", () => ({ costiPerDestinazione: () => [{ id:"costo" }] }));
vi.mock("@/lib/ddt/documentiPersistenti", () => ({ documentiDb: {
  from(tabella:string) {
    stato.letture(tabella);
    return {
      select(campi:string) { if(tabella==="fatture_ricevute") stato.colonne.push(campi); return this; },
      eq(){ return this; }, contains(){ return this; }, is(){ return this; },
      order(){ return this; }, in(){ return this; }, range(){ return Promise.resolve([]); },
    };
  },
} }));
// useQuery è finto: qui si leggono solo le opzioni, senza montare un componente.
const leggiOpzioni = useDocumentiCostoCommessa;
function opzioni() {
  return leggiOpzioni("commessa",true) as unknown as {
    enabled:boolean; queryFn:()=>Promise<unknown>; queryKey:unknown[];
  };
}
it.each(["can_view_costs.2", "can_view_costs.3"])("revoca %s blocca anche il ricaricamento", async id => {
  stato.letture.mockClear();
  stato.permessi = {canViewCosts:true,actionPolicy:{version:1,actions:{[id]:{decision:"deny",scope:"company"}}}};
  const lettura = opzioni();
  expect(lettura.enabled).toBe(false);
  await expect(lettura.queryFn()).rejects.toThrow("Accesso negato");
  expect(stato.letture).not.toHaveBeenCalled();
});
it("separa la cache dopo la revoca e richiede solo i riferimenti senza permesso sulle righe", async () => {
  stato.colonne.length=0;
  stato.permessi={canViewCosts:true,canViewOrderPayables:true,actionPermissionsRevision:1};
  const prima=opzioni();
  await prima.queryFn();
  stato.permessi={canViewCosts:true,canViewOrderPayables:false,actionPermissionsRevision:2};
  const dopo=opzioni();
  expect(dopo.queryKey).not.toEqual(prima.queryKey);
  await dopo.queryFn();
  expect(stato.colonne).toHaveLength(2);
  expect(stato.colonne[0]).toContain("righe");
  expect(stato.colonne[1]).not.toMatch(/righe|totale_documento|imponibile_totale/);
  stato.permessi.actionPermissionsRevision=3;
  expect(opzioni().queryKey).not.toEqual(dopo.queryKey);
});
