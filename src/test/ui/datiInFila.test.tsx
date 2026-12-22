import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AssegnaOrario } from "@/components/hr/AssegnaOrario";
import { DatiConsulente } from "@/components/hr/DatiConsulente";
import type { HrProfilo } from "@/types/hr";

const m = vi.hoisted(() => ({
  profili: [] as unknown[], scritte: [] as { dati: Record<string, unknown>; filtri: Record<string, unknown> }[], esito: {} as Record<string, unknown>,
  conferma: vi.fn(async () => false), ok: vi.fn(), no: vi.fn(), rilette: vi.fn(), p: { isAdmin: false, canEditPersone: true, solaLettura: false, isLoading: false },
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.p }));
vi.mock("@/hooks/useOperai", () => ({ oggiRoma: () => "2026-12-22" }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({ data: m.profili }), rileggiProfili: m.rilette }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => m.conferma }));
vi.mock("sonner", () => ({ toast: { success: m.ok, error: m.no } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ update: (dati: Record<string, unknown>) => {
  const filtri: Record<string, unknown> = {};
  const q = { eq: (k: string, v: unknown) => { filtri[k] = v; return q; }, select: () => q, maybeSingle: async () => {
    m.scritte.push({ dati, filtri });
    const id = String(filtri.id);
    return id in m.esito ? m.esito[id] : { data: { id }, error: null as unknown };
  } };
  return q;
} }) } }));

const p = (id: string, cognome: string, nome: string, altro: Partial<HrProfilo> = {}) => ({ id, cognome, nome, attivo: true, tipo_contratto: "indeterminato", updated_at: `v-${id}`, ...altro });
const COLOMBO = "CLMGNN80A01H501J";
const mostra = (x: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{x}</QueryClientProvider>);
const scrivi = (etichetta: string, valore: string) => fireEvent.change(screen.getByLabelText(etichetta), { target: { value: valore } });

beforeEach(() => {
  m.scritte.length = 0; m.esito = {}; m.conferma.mockClear(); m.ok.mockClear(); m.no.mockClear(); m.rilette.mockClear();
  m.p = { isAdmin: false, canEditPersone: true, solaLettura: false, isLoading: false };
  m.profili = [p("c", "Colombo", "Giovanni"), p("b", "Bello", "Antonio", { data_assunzione: "2024-01-08" }), p("ok", "Verdi", "Ugo", { codice_fiscale: "X", data_assunzione: "2020-01-01" })];
});
afterEach(cleanup);

it("compila in fila: salva solo le righe scritte e in ordine, una lettura sola alla fine", async () => {
  mostra(<DatiConsulente />);
  fireEvent.click(screen.getByRole("button", { name: "Compila in fila (2)" }));
  // Quello che c'è già si legge e basta: a Bello manca solo il codice.
  expect(screen.queryByLabelText("Data di assunzione — Bello Antonio")).toBeNull();
  scrivi("Codice Fiscale — Colombo Giovanni", COLOMBO.toLowerCase());
  scrivi("Data di assunzione — Colombo Giovanni", "2020-02-03");
  scrivi("Codice Fiscale — Bello Antonio", COLOMBO);
  // Lo stesso codice su due persone: nessuna delle due si salva finché non si corregge.
  expect((screen.getByRole("button", { name: "Salva" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("2 da correggere")).toBeTruthy();
  scrivi("Codice Fiscale — Bello Antonio", "");
  fireEvent.click(screen.getByRole("button", { name: "Salva (1)" }));
  await waitFor(() => expect(m.ok).toHaveBeenCalledWith("1 scheda salvata"));
  expect(m.scritte).toHaveLength(1);
  expect(m.scritte[0].filtri).toEqual({ id: "c", company_id: "az", updated_at: "v-c" });
  expect(m.scritte[0].dati).toMatchObject({ codice_fiscale: COLOMBO, data_assunzione: "2020-02-03", data_nascita: "1980-01-01", sesso: "M" });
  expect(m.rilette).toHaveBeenCalledTimes(1);
});

it("chi non si salva resta lì col motivo, e uscire con cose scritte chiede conferma", async () => {
  m.esito = { c: { data: null, error: null } };
  mostra(<DatiConsulente />);
  fireEvent.click(screen.getByRole("button", { name: "Compila in fila (2)" }));
  scrivi("Data di assunzione — Colombo Giovanni", "2020-02-03");
  fireEvent.click(screen.getByRole("button", { name: "Salva (1)" }));
  expect(await screen.findByText("Questa scheda è cambiata nel frattempo: ricontrolla e salva di nuovo.")).toBeTruthy();
  expect((screen.getByLabelText("Data di assunzione — Colombo Giovanni") as HTMLInputElement).value).toBe("2020-02-03");
  fireEvent.click(screen.getByRole("button", { name: "Chiudi finestra" }));
  await waitFor(() => expect(m.conferma).toHaveBeenCalledTimes(1));
  expect(screen.getByText("Dati per il consulente")).toBeTruthy();
});

it("l'elenco incollato riempie le caselle vuote senza salvare e senza toccare quello scritto a mano", () => {
  mostra(<DatiConsulente />);
  fireEvent.click(screen.getByRole("button", { name: "Compila in fila (2)" }));
  scrivi("Data di assunzione — Colombo Giovanni", "2019-09-09");
  scrivi("Elenco da incollare", `Colombo Giovanni\t${COLOMBO}\t03/02/2020\nChi Lo Sa 01/01/2020`);
  fireEvent.click(screen.getByRole("button", { name: "Riempi le caselle" }));
  expect((screen.getByLabelText("Codice Fiscale — Colombo Giovanni") as HTMLInputElement).value).toBe(COLOMBO);
  expect((screen.getByLabelText("Data di assunzione — Colombo Giovanni") as HTMLInputElement).value).toBe("2019-09-09");
  expect(screen.getByText("1 riga senza una persona sicura: scrivila a mano")).toBeTruthy();
  expect(m.scritte).toEqual([]);
});

it("assegna l'orario a chi non ce l'ha; part time e chi ne ha già uno si scelgono apposta", async () => {
  m.profili = [p("a", "Abate", "Zoe"), p("b", "Bello", "Antonio"), p("pt", "Corti", "Pia", { orario_tipo: "part_time" } as Partial<HrProfilo>),
    p("gia", "Dini", "Ivo", { ore_giornaliere: 8, giorni_lavorativi: ["Lun", "Mar"], orario_inizio: "07:00:00", orario_fine: "16:00:00", pausa_pranzo_minuti: 60 } as Partial<HrProfilo>)];
  mostra(<AssegnaOrario />);
  fireEvent.click(screen.getByRole("button", { name: "Assegna un orario (3)" }));
  const finestra = screen.getByRole("dialog");
  const spunta = (nome: string) => within(finestra).getByRole("checkbox", { name: nome, hidden: true }).getAttribute("aria-checked");
  expect([spunta("Abate Zoe"), spunta("Bello Antonio"), spunta("Corti Pia"), spunta("Dini Ivo")]).toEqual(["true", "true", "false", "false"]);
  expect(within(finestra).getByText("8 ore al giorno, 16 a settimana")).toBeTruthy();
  fireEvent.click(within(finestra).getByRole("button", { name: "Mercoledì" }));
  fireEvent.click(within(finestra).getByRole("checkbox", { name: "Bello Antonio" }));
  fireEvent.click(within(finestra).getByRole("button", { name: "Assegna a 1 persona" }));
  await waitFor(() => expect(m.ok).toHaveBeenCalledWith("Orario assegnato a 1 persona"));
  expect(m.scritte.map((s) => s.filtri.id)).toEqual(["a"]);
  expect(m.scritte[0].dati).toMatchObject({ giorni_lavorativi: ["Lun", "Mar", "Mer"], orario_inizio: "07:00", orario_fine: "16:00", ore_giornaliere: 8, ore_settimanali: 24, pausa_pranzo_minuti: 60 });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("un orario impossibile non si salva, e chi guarda soltanto non vede i pulsanti", () => {
  m.profili = [p("a", "Abate", "Zoe")];
  mostra(<AssegnaOrario />);
  fireEvent.click(screen.getByRole("button", { name: "Assegna un orario (1)" }));
  scrivi("Fine lavoro", "07:00");
  expect(screen.getByRole("alert").textContent).toBe("La fine deve venire dopo l'inizio.");
  expect((screen.getByRole("button", { name: "Assegna a 1 persona" }) as HTMLButtonElement).disabled).toBe(true);
  cleanup(); m.p = { ...m.p, solaLettura: true };
  mostra(<><AssegnaOrario /><DatiConsulente /></>);
  expect(screen.queryAllByRole("button")).toEqual([]);
});

it("dalle schede incomplete si scrive anche il cellulare; per il consulente non si chiede", async () => {
  m.profili = [p("c", "Colombo", "Giovanni", { codice_fiscale: COLOMBO, data_assunzione: "2020-02-03" })];
  mostra(<DatiConsulente />);
  expect(screen.queryByRole("button", { name: /^Compila in fila/ })).toBeNull();
  cleanup();
  mostra(<DatiConsulente conCellulare />);
  fireEvent.click(screen.getByRole("button", { name: "Compila in fila (1)" }));
  scrivi("Cellulare — Colombo Giovanni", "081 1234567");
  expect((screen.getByRole("button", { name: "Salva" }) as HTMLButtonElement).disabled).toBe(true);
  scrivi("Cellulare — Colombo Giovanni", "333 1112223");
  fireEvent.click(screen.getByRole("button", { name: "Salva (1)" }));
  await waitFor(() => expect(m.scritte).toHaveLength(1));
  expect(m.scritte[0].dati).toMatchObject({ telefono: "333 1112223" });
  expect(m.scritte[0].dati).not.toHaveProperty("codice_fiscale");
});
