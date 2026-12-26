import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useCompanyCostsData, type CostsFilters } from "@/hooks/useCompanyCostsData";

const m = vi.hoisted(() => ({
  deny: "", admin: false, access: true,
  enabled: new Map<string,boolean>(), refresh: vi.fn(), params: vi.fn(),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    isLoading: false, isAdmin: m.admin, canViewCosts: m.access,
    actionPolicy: {version: 1, actions: m.deny ? {[m.deny]: {decision: "deny",scope:"company"}} : {}},
  }),
}));
vi.mock("@/hooks/useParametriCostoPersonale", () => ({
  useParametriCostoPersonale: (enabled:boolean) => {m.params(enabled);return {};},
}));
vi.mock("@tanstack/react-query", async importOriginal => ({
  ...await importOriginal<typeof import("@tanstack/react-query")>(),
  useQuery: ({queryKey,enabled}:{queryKey:string[];enabled:boolean}) => {
    const key=queryKey.slice(0,2).join("/");
    m.enabled.set(key,enabled);
    // Anche una query disabilitata può restituire la cache precedente.
    const data=key==="costs/employees" ? [{id:"p",first_name:"Paga",last_name:"Riservata",gross_salary:2500,created_at:new Date().toISOString()}]
      : key==="costs/commissions" ? [{id:"v",commission_amount:100,salesperson:{first_name:"Premio",last_name:"Riservato"}}]
      : key==="break-even-margini/c" ? {marginePerc:37,commessaMedia:2000} : undefined;
    return {data,isLoading:false,refetch:()=>m.refresh(key)};
  },
}));
const filters:CostsFilters={periodFilter:"all",statusFilter:"all",categoryFilter:"all",supplierFilter:"all",originFilter:"all",searchQuery:""};
beforeEach(()=>{m.enabled.clear();m.deny="";m.admin=false;m.access=true;vi.clearAllMocks();});
afterEach(cleanup);

it.each(["can_view_costs.3","can_view_employees.2","can_view_employees.3","can_view_margins.1","can_view_margins.2","can_view_margins.3"])("revoca %s a riepilogo aperto", id=>{
  const {result,rerender}=renderHook(()=>useCompanyCostsData("c",filters));
  const names=()=>result.current.allOrderDerivedCosts.map(row=>row.name).join(" ");
  expect(names()).toContain("Paga Riservata");
  expect(names()).toContain("Premio Riservato");
  m.deny=id;
  rerender();
  const salaryHidden=!id.startsWith("can_view_margins");
  expect(names()).not.toContain(salaryHidden?"Paga Riservata":"Premio Riservato");
  expect(names()).toContain(salaryHidden?"Premio Riservato":"Paga Riservata");
  const source=salaryHidden?"costs/employees":"costs/commissions";
  expect(m.enabled.get(source)).toBe(false);
  expect(m.enabled.get("break-even-margini/c")).toBe(false);
  expect(m.params).toHaveBeenLastCalledWith(!salaryHidden);
  expect(result.current.breakEvenData).toBeUndefined();
  expect(result.current.riepilogoParziale).toBe(true);
  result.current.refetchAll();
  expect(m.refresh).not.toHaveBeenCalledWith(source);
  m.deny="";
  rerender();
  expect(result.current.riepilogoParziale).toBe(false);
  expect(names()).toContain("Paga Riservata");
  expect(names()).toContain("Premio Riservato");
});

it("alla revoca di Costi non riutilizza le proiezioni né aggiorna le fonti",()=>{
 const {result,rerender}=renderHook(()=>useCompanyCostsData("c",filters));
 m.access=false;
 rerender();
 expect(result.current.allOrderDerivedCosts).toEqual([]);
 result.current.refetchAll();
 expect(m.refresh).not.toHaveBeenCalled();
});
