import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HrOreFatturabili } from "@/components/personale/HrOreFatturabili";
const state = vi.hoisted(()=>({ allowed:true,error:false,pending:false,refetch:vi.fn(),read:vi.fn() }));
vi.mock("@/hooks/useHrCommessaOre",()=>({useHrCommessaOre:(...args: unknown[])=>{
  state.read(...args);
  return { allowed:state.allowed,isError:state.error,isPending:state.pending,refetch:state.refetch,
    rights:{costs:true,amounts:true,margins:true},
    data:state.error || state.pending ? undefined : {workedHours:10,billableHours:8,laborCost:250,revenue:360,laborMargin:110,
      pendingReports:0,missingSnapshots:0,invalidSnapshots:0,missingPrices:0,nonHourlyLines:0,confirmedLines:1,draftLines:0,invoicedLines:0} };
}}));
beforeEach(()=>{state.allowed=true;state.error=false;state.pending=false;state.refetch.mockReset();state.read.mockReset();});
afterEach(cleanup);
const view=()=>render(<MemoryRouter><HrOreFatturabili orderId="ordine" /></MemoryRouter>);
it("apre il confronto separato e rimanda al rendiconto nativo",()=>{
  view();
  expect(state.read.mock.lastCall?.[2]).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"Ore lavorate e rendicontate"}));
  expect(state.read.mock.lastCall?.[2]).toBe(true);
  expect(screen.getByText("10 h")).toBeVisible();expect(screen.getByText("8 h")).toBeVisible();
  expect(screen.getByText(/250,00/)).toBeVisible();expect(screen.getByText(/360,00/)).toBeVisible();expect(screen.getByText(/110,00/)).toBeVisible();
  expect(screen.getByText("Ricavo netto confermato")).toBeVisible();
  expect(screen.getByText(/impostazione corrente del rendiconto di commessa/)).toBeVisible();
  expect(screen.getByRole("link",{name:"Apri rendiconti e ore fatturabili"})).toHaveAttribute("href","/azienda/ordini/ordine?tab=cantiere&vista_cantiere=diario&sezione=rendiconti");
});
it("l'errore nasconde i numeri e consente di riprovare",()=>{
  state.error=true;view();fireEvent.click(screen.getByRole("button",{name:"Ore lavorate e rendicontate"}));
  expect(screen.getByRole("alert")).toBeVisible();expect(screen.queryByText(/250,00/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Riprova"}));expect(state.refetch).toHaveBeenCalledOnce();
});
it("non mostra dettagli del personale dopo una revoca del ruolo",()=>{
  state.allowed=false;view();expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
