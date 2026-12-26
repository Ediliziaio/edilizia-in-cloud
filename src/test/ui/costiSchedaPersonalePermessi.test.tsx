import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import CompanyCosts from "@/pages/azienda/CompanyCosts";

const role=vi.hoisted(()=>({deny:"",admin:false}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({
  isLoading:false,isAdmin:role.admin,canViewEmployees:true,canViewCosts:true,
  canViewMargins:true,canViewControlloGestione:true,
  actionPolicy:{version:1,actions:role.deny?{[role.deny]:{decision:"deny",scope:"company"}}:{}},
})}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:"c"}})}));
vi.mock("@/hooks/use-mobile",()=>({useIsMobile:()=>false}));
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=> (s:string)=>s}));
vi.mock("@/components/costi/PersonnelCostsTab",()=>({default:()=> <p>Retribuzione simulata</p>}));
vi.mock("@/components/costi/CostsOverviewTab",()=>({default:()=> <p>Riepilogo autorizzato</p>}));
vi.mock("@/components/costi/UtenzeTab",()=>({default: (): null => null}));
vi.mock("@/components/forecast/CompanyCostsManager",()=>({default: (): null => null}));
const page=()=> <MemoryRouter initialEntries={["/azienda/costi?tab=personale"]}><CompanyCosts/></MemoryRouter>;
afterEach(()=>{cleanup();role.deny="";role.admin=false;});

it.each(["can_view_costs.3","can_view_employees.2","can_view_employees.3"])("revoca %s anche con la scheda aperta",id=>{
  const result=render(page());
  expect(screen.getByText("Retribuzione simulata")).toBeInTheDocument();
  role.deny=id;
  result.rerender(page());
  expect(screen.queryByText("Retribuzione simulata")).toBeNull();
  expect(screen.queryByRole("tab",{name:"Personale"})).toBeNull();
  expect(screen.queryByRole("tab",{name:"Struttura"})).toBeNull();
  expect(screen.getByText("Riepilogo autorizzato")).toBeInTheDocument();
  role.deny="";
  result.rerender(page());
  expect(screen.getByText("Retribuzione simulata")).toBeInTheDocument();
});
it("un link diretto non apre una scheda negata",()=>{
  role.deny="can_view_costs.3";
  render(page());
  expect(screen.queryByText("Retribuzione simulata")).toBeNull();
  expect(screen.getByText("Riepilogo autorizzato")).toBeInTheDocument();
});
it("l’amministratore conserva l’accesso",()=>{
  role.admin=true;
  role.deny="can_view_costs.3";
  render(page());
  expect(screen.getByText("Retribuzione simulata")).toBeInTheDocument();
});
