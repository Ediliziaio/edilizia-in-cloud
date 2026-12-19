import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import MarketingAppointmentsList from "@/components/marketing/MarketingAppointmentsList";
import type { MarketingAppointment } from "@/types/marketingCalendar";
vi.mock(
  "@/contexts/AuthContext",
  () => ({ useAuth: () => ({ effectiveCompany: { id: "a" } }) }),
);
vi.mock(
  "@/hooks/useGoogleCalendarSync",
  () => ({ useGoogleCalendarSync: () => ({}) }),
);
vi.mock(
  "@/hooks/useAppleCalendarSync",
  () => ({ useAppleCalendarSync: () => ({}) }),
);
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock(
  "@/lib/campo/lingua/LinguaCampo",
  () => ({ useT: () => (s: string) => s, dateFnsCampo: (): undefined => undefined }),
);
it("combina provenienza e ricerca senza attribuire al gestionale una provenienza sconosciuta", () => {
  const appointments = ["crm", "google", undefined].map((
    calendarOrigin,
    i,
  ) => ({
    calendarOrigin,
    id: String(i),
    title: ["Cliente demo", "Incontro", "Incerto"][i],
    status: "confermato",
    appointment_date: "2099-12-01",
  })) as MarketingAppointment[];
  render(
    <MarketingAppointmentsList
      appointments={appointments}
      onClickAppointment={vi.fn()}
      onRefresh={vi.fn()}
    />,
  );
  const table = within(screen.getByRole("table"));
  expect(table.getAllByRole("row")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: "Google Calendar" }));
  expect(table.getByText("Incontro")).toBeTruthy();
  expect(table.queryByText("Cliente demo")).toBeNull();
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Cliente demo" },
  });
  expect(table.queryByText("Incontro")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Gestionale" }));
  expect(table.getByText("Cliente demo")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });
  expect(table.queryByText("Incerto")).toBeNull();
});

it("mostra anche i conflitti passati e apre la scheda senza collegare clienti automaticamente", () => {
  const open = vi.fn();
  const base = {title:"Visita", id:"a", status:"confermato", appointment_date:"2020-12-10", appointment_time:"10:50", appointment_end_time:"11:20", formatted_address:"Milano"} as MarketingAppointment;
  const {container} = render(<MarketingAppointmentsList showAllInitially appointments={[base, {...base, id:"b", contact_id:"c", contact_name:"Cliente demo"}]} onClickAppointment={open} onRefresh={vi.fn()} />);
  const scope = within(container);
  fireEvent.click(scope.getByRole("button", {name:"Senza cliente"}));
  fireEvent.change(scope.getByRole("textbox"), {target:{value:"Milano"}});
  expect(scope.queryByText("Cliente demo")).toBeNull();
  expect(scope.getByText("10:50–11:20")).toBeTruthy();
  fireEvent.click(scope.getByRole("button", {name:"Associa cliente"}));
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith(base);
});

it("separa gli esiti mancanti dai blocchi e ordina i titoli", () => {
  const base = {title:"Visita B", id:"a", status:"confermato", appointment_date:"2020-12-10", appointment_time:"10:50"} as MarketingAppointment;
  const {container} = render(<MarketingAppointmentsList appointments={[base,{...base,id:"b",title:"Visita A"},{...base,id:"c",title:"Blocco",is_blocked_slot:true}]} onClickAppointment={vi.fn()} onRefresh={vi.fn()}/>);
  const scope=within(container);
  fireEvent.click(scope.getByRole("button",{name:/Senza esito/}));
  expect(scope.queryByText("Blocco")).toBeNull();
  fireEvent.click(scope.getByRole("button",{name:/Titolo/}));
  expect(scope.getAllByRole("row")[1].textContent).toContain("Visita A");
  fireEvent.click(scope.getByRole("button",{name:/Titolo/}));
  expect(scope.getAllByRole("row")[1].textContent).toContain("Visita B");
});
