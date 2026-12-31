import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import { DatiDaCompletare, PaginaPiano } from "@/components/attivita/PaginaPiano";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";

afterEach(cleanup);

it("separa la stima assente da zero e apre la scheda corretta", () => {
  const open = vi.fn();
  const rows = [
    {id:"1",title:"Posa",estimated_hours:0},
    {id:"2",title:"Consegna",estimated_hours:null,due_date:"2026-12-01",planned_start:"2026-12-01"},
    {id:"3",title:"Completa",estimated_hours:4,due_date:"2026-12-01",planned_start:"2026-12-01"},
  ] as DashboardTask[];
  render(<DatiDaCompletare rows={rows} open={open} project={()=> "A"}/>);
  fireEvent.click(screen.getByText(/Dati da completare/));
  fireEvent.click(screen.getByRole("button",{name:"Ore previste · 1"}));
  expect(screen.queryByText(/Posa/)).toBeNull();
  fireEvent.click(screen.getByText(/Consegna/));
  expect(open).toHaveBeenCalledWith(rows[1]);
});

it("limita il rendering, mantiene i dati e non lascia pagine vuote al cambio del filtro", () => {
  const rows=Array.from({length:5000},(_,i)=>i);
  const lista=(righe:number[])=><PaginaPiano titolo="Piano" righe={righe} limite={100}>
    {pagina=><ul>{pagina.map(id=><li key={id}>Riga {id}</li>)}</ul>}
  </PaginaPiano>;
  const view=render(lista(rows));
  expect(screen.getAllByRole("listitem")).toHaveLength(100);
  fireEvent.click(screen.getByText("Successive"));
  expect(screen.getByText("Riga 100")).toBeTruthy();
  view.rerender(lista(rows.slice(0,1)));
  expect(screen.getByText("Riga 0")).toBeTruthy();
  expect(rows).toHaveLength(5000);
});
