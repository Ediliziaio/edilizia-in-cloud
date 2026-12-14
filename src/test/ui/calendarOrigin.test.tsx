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
