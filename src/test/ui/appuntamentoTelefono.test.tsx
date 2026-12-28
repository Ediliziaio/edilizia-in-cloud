import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const w = vi.hoisted(() => ({ mobile: true, sola: false, scritte: [] as { tabella: string; tipo: string; dati: any }[], annulla: vi.fn(), chiudi: vi.fn(), contattiRotti: false }));
const mario = { id: "c1", first_name: "Mario", last_name: "Rossi", phone: "333 1234567", email: null as string | null, city: "Verona", address: "Via Roma 1", postal_code: "37121", province: "VR", source: null as string | null };
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => w.mobile }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "a1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: w.sola, onlyAssigned: false, canViewMarketingContacts: true, canViewMarketingOpportunities: true }) }));
vi.mock("@/hooks/useGoogleCalendarSync", () => ({ useGoogleCalendarSync: () => ({}) }));
vi.mock("@/hooks/useAppleCalendarSync", () => ({ useAppleCalendarSync: () => ({}) }));
vi.mock("@/components/shared/AddressAutocomplete", () => ({ default: (): null => null, emptyAddress: { address_line: "", address_city: "", address_postal_code: "", address_province: "", address_country: "IT", address_notes: "", formatted_address: "", lat: null as number | null, lng: null as number | null, place_id: "" } }));
vi.mock("@/components/shared/AddressMapPreview", () => ({ default: (): null => null }));
vi.mock("@/components/marketing/CalendarSuggestions", () => ({ default: (): null => null }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    let scrive = false, uno = false;
    const esito = () => {
      if (scrive) return { data: { id: "ap1" }, error: null as unknown };
      if (tabella === "marketing_contacts") return w.contattiRotti && !uno ? { data: null, error: new Error("rete") } : { data: uno ? mario : [mario], error: null as unknown };
      if (tabella === "appointments") return { data: uno ? null : [{ id: "altro", title: "Altro", appointment_time: "10:00:00", appointment_end_time: "11:00:00", formatted_address: null as unknown, lat: null as unknown, lng: null as unknown }], error: null as unknown };
      return { data: uno ? null : [], error: null as unknown };
    };
    const b: any = new Proxy({}, { get: (_t, k: string) => {
      if (k === "then") return (ok: any, ko: any) => Promise.resolve(esito()).then(ok, ko);
      return (dati: unknown) => {
        if (k === "insert" || k === "update") { scrive = true; w.scritte.push({ tabella, tipo: k, dati }); }
        if (k === "single" || k === "maybeSingle") uno = true;
        return b;
      };
    } });
    return b;
  };
  return { supabase: { from: catena, functions: { invoke: async () => ({ data: null as unknown, error: null as unknown }) }, rpc: async (nome: string, dati: unknown) => {
    if (nome === "commercial_cancel_booking") { w.annulla(dati); return { data: { id: "ap1", outbox_managed: false }, error: null as unknown }; }
    if (nome === "resolve_company_features") return { data: [{ feature_key: "crm_advanced_access", is_enabled: false }], error: null as unknown };
    return { data: null, error: { code: "PGRST202", message: "Function not found" } };
  } } };
});

import MarketingAppointmentDialog from "@/components/marketing/MarketingAppointmentDialog";

const salvato = { id: "ap1", title: "Rilievo finestre", description: "Portare il metro", appointment_date: "2027-03-10", appointment_time: "09:00:00", appointment_end_time: "10:00:00", appointment_type: "generico", assigned_to: "u1", calendar_id: "k1", contact_id: "c1", status: "confermato", is_completed: false, formatted_address: "Via Verdi 2, Verona" };
function apri(appointment: any = null, altro: Record<string, unknown> = {}) {
  render(<MemoryRouter initialEntries={["/azienda/marketing/calendario"]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MarketingAppointmentDialog open schermateTelefono onOpenChange={w.chiudi} appointment={appointment} onSaved={() => {}} defaultDate="2027-03-10"
      calendars={[{ id: "k1", name: "Mio", owner_id: "u1", calendar_type: "personal" }, { id: "k2", name: "Collega", owner_id: "u2", calendar_type: "personal" }]}
      users={[{ id: "u1", first_name: "Primo", last_name: "Venditore" }, { id: "u2", first_name: "Secondo", last_name: "Venditore" }]} {...altro} />
  </QueryClientProvider></MemoryRouter>);
}
beforeEach(() => { Object.assign(w, { mobile: true, sola: false, contattiRotti: false }); w.scritte.length = 0; vi.clearAllMocks(); });

it("aperto dal telefono dice chi, quando e dove, e si chiama o si va da lì", async () => {
  apri(salvato);
  const s = screen.getByRole("dialog", { name: "Appuntamento" });
  expect(await within(s).findByText("Mario Rossi")).toBeTruthy();
  expect(within(s).getByText(/09:00–10:00/)).toBeTruthy();
  expect(within(s).getByRole("link", { name: /Chiama/ }).getAttribute("href")).toBe("tel:3331234567");
  expect(decodeURIComponent(within(s).getByRole("link", { name: /Naviga/ }).getAttribute("href")!)).toContain("Via Verdi 2, Verona");
  expect(within(s).getByText("Portare il metro")).toBeTruthy();
});

it("si sposta toccando l'ora: scrive solo gli orari", async () => {
  apri(salvato);
  fireEvent.click(await screen.findByRole("button", { name: "Sposta" }));
  const s = screen.getByRole("dialog", { name: "Quando lo sposti?" });
  expect(within(s).getByRole("button", { name: "Sposta alle 09:00" })).toBeDisabled();
  expect(await within(s).findByRole("button", { name: "10:30, già occupata" })).toBeTruthy();
  fireEvent.click(within(s).getByRole("button", { name: "14:30" }));
  fireEvent.click(within(s).getByRole("button", { name: "Sposta alle 14:30" }));
  await waitFor(() => expect(w.chiudi).toHaveBeenCalledWith(false));
  expect(w.scritte.filter((x) => x.tabella === "appointments")).toEqual([{ tabella: "appointments", tipo: "update", dati: { appointment_time: "14:30:00", appointment_end_time: "15:30:00" } }]);
});

it("tornando indietro lo spostamento non resta scelto", async () => {
  apri(salvato);
  fireEvent.click(await screen.findByRole("button", { name: "Sposta" }));
  fireEvent.click(screen.getByRole("button", { name: "14:30" }));
  fireEvent.click(screen.getByRole("button", { name: "Torna indietro" }));
  fireEvent.click(screen.getByRole("button", { name: "Sposta" }));
  expect(screen.getByRole("button", { name: "Sposta alle 09:00" })).toBeDisabled();
  expect(w.scritte).toHaveLength(0);
});

it("annullare chiede conferma e usa l'annullamento di sempre", async () => {
  apri(salvato);
  fireEvent.click(await screen.findByRole("button", { name: "Annulla appuntamento" }));
  expect(w.annulla).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Annulla l'appuntamento" }));
  await waitFor(() => expect(w.annulla).toHaveBeenCalledWith({ p_appointment: "ap1", p_company_id: "a1" }));
});

it("in sola lettura non si sposta e non si annulla", async () => {
  w.sola = true;
  apri(salvato);
  await screen.findByText("Mario Rossi");
  expect(screen.queryByRole("button", { name: "Sposta" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Annulla appuntamento" })).toBeNull();
});

it("si fissa in tre passi, sul proprio calendario e dal cliente", async () => {
  apri();
  fireEvent.click(await screen.findByRole("button", { name: /Mario Rossi/ }));
  fireEvent.click(await screen.findByRole("button", { name: "15:00" }));
  fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
  expect(await screen.findByText("Via Roma 1, 37121 Verona, VR")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Fissa l'appuntamento" }));
  await waitFor(() => expect(w.chiudi).toHaveBeenCalledWith(false));
  const nuovo = w.scritte.find((x) => x.tabella === "appointments")!;
  expect(nuovo).toMatchObject({ tipo: "insert", dati: { company_id: "a1", contact_id: "c1", calendar_id: "k1", assigned_to: "u1", created_by: "u1", title: "Appuntamento con Mario Rossi", appointment_date: "2027-03-10", appointment_time: "15:00:00", address_line: "Via Roma 1", address_city: "Verona" } });
  expect(w.scritte.some((x) => x.tabella === "marketing_contacts")).toBe(false);
});

it("«Aggiungi altri dettagli» apre il modulo con quello già scelto", async () => {
  apri(null, { defaultContactId: "c1" });
  fireEvent.click(await screen.findByRole("button", { name: "Avanti" }));
  await screen.findByText("Via Roma 1, 37121 Verona, VR");
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi altri dettagli" }));
  expect(await screen.findByDisplayValue("Appuntamento con Mario Rossi")).toBeTruthy();
  expect(document.querySelector("[data-schermata-telefono]")).toBeNull();
});

it("se i contatti non si leggono lo dice", async () => {
  w.contattiRotti = true;
  apri();
  expect((await screen.findByRole("alert")).textContent).toContain("Non riesco a leggere i contatti.");
  expect(screen.queryByText("Nessun contatto trovato.")).toBeNull();
});

it("da computer, e dentro un'altra finestra, resta il modulo di sempre", async () => {
  w.mobile = false;
  apri(salvato);
  expect(await screen.findByRole("button", { name: "Salva modifiche" })).toBeTruthy();
  expect(document.querySelector("[data-schermata-telefono]")).toBeNull();
});
it("dentro la scheda di una trattativa, anche dal telefono, resta il modulo", async () => {
  apri(salvato, { schermateTelefono: false });
  expect(await screen.findByRole("button", { name: "Salva modifiche" })).toBeTruthy();
});

it("dal computer un appuntamento nuovo non propone oggi: senza un giorno scelto non si salva", async () => {
  w.mobile = false;
  apri(null, { defaultDate: undefined, defaultContactId: "c1", defaultTitle: "Presentazione offerta" });
  // Cambiare solo l'ora era il modo in cui partiva al cliente la data di oggi.
  fireEvent.change(await screen.findByLabelText("Ora inizio *"), { target: { value: "17:10" } });
  expect(screen.getByRole("button", { name: "Seleziona data" })).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Prenota appuntamento" }).at(-1)!);
  await new Promise((r) => setTimeout(r, 50));
  expect(w.scritte.filter((s) => s.tabella === "appointments")).toEqual([]);
});
