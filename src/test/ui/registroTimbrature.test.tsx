import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RegistraPiuPersoneDialog } from "@/components/personale/RegistraPiuPersoneDialog";
import { RegistroGiornate, useColonneRegistro } from "@/components/personale/RegistroGiornate";
import type { EventoRegistro } from "@/hooks/useRegistroGiornate";
import type { PersonaOggi } from "@/lib/personale/attesiOggi";
import { giornateRegistro } from "@/lib/personale/registroGiornate";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/hooks/useColonneTabella", () => ({ useColonneTabella: (_n: string, colonne: unknown[]) => ({ colonne }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);
const mostra = (x: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{x}</QueryClientProvider></MemoryRouter>);

it("una riga per giornata: le timbrature si aprono sulla riga", () => {
  const ev = (ora: string, tipo: string) => ({ id: ora, profilo_id: "a", profilo_nome: "Mario", profilo_cognome: "Rossi", data_evento: "2026-11-30", ora_evento: `${ora}:00`, tipo, fonte: "app", colore: null, sede_id: null }) as EventoRegistro;
  const giornate = giornateRegistro({ oggi: "2026-12-22", righe: [ev("08:00", "entrata"), ev("12:00", "pausa_inizio")], profili: [], richieste: [], corrette: [], festivita: [] });
  const Prova = () => <RegistroGiornate giornate={giornate} tab={useColonneRegistro()} chiave="x" />;
  mostra(<Prova />);
  expect(screen.getAllByRole("row")).toHaveLength(2);
  expect(screen.getByText("Uscita mancante")).toBeTruthy();
  expect(screen.queryByText("Inizio pausa")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Timbrature di Mario Rossi/ }));
  expect(screen.getByText("Inizio pausa")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Apri la giornata in Presenze" }).getAttribute("href")).toContain("presenze_giorno=2026-11-30");
});

it("registra solo chi si sceglie e chi si può; chi fallisce resta con il motivo e lo stesso codice", async () => {
  const chiudi = vi.fn(); let rotto = true;
  m.rpc.mockImplementation(async (nome: string, a: { p_profilo: string }) => nome === "hr_contesto_assenza_presenze"
    ? { error: null, data: { orePreviste: 8, chiuso: false, giornata: null, richieste: a.p_profilo === "c" ? [{ id: "r" }] : [], registro: [], ferieGiorni: 10, permessiOre: 0, oreGiornaliere: 8 } }
    : a.p_profilo === "b" && rotto ? { data: null, error: { code: "P0001", message: "La giornata è cambiata: ricarica i dati" } } : { data: "ok", error: null });
  const persone = ["a", "b", "c", "d"].map((id) => ({ id, nome: "Persona", cognome: id.toUpperCase(), gruppo: "manca" })) as PersonaOggi[];
  mostra(<RegistraPiuPersoneDialog persone={persone} giorno="2026-12-22" onClose={chiudi} />);
  expect((screen.getByRole("button", { name: "Registra" }) as HTMLButtonElement).disabled).toBe(true);
  for (const x of ["A", "B", "C"]) fireEvent.click(screen.getByRole("checkbox", { name: `Persona ${x}` }));
  expect(await screen.findByText("Ha già una richiesta per oggi")).toBeTruthy();
  expect(screen.getAllByText("saldo 10 → 9 gg")).toHaveLength(2);
  fireEvent.click(await screen.findByRole("button", { name: "Registra 2 persone" }));
  expect((await screen.findByRole("alert")).textContent).toContain("La giornata è cambiata");
  expect(screen.queryByText("Persona A")).toBeNull(); expect(chiudi).not.toHaveBeenCalled();
  const salvate = () => m.rpc.mock.calls.filter((c) => c[0] === "hr_salva_assenza_presenze").map((c) => c[1]);
  expect(salvate().map((x) => [x.p_profilo, x.p_tipo, x.p_ore_assenza, x.p_ore_lavorate])).toEqual([["a", "ferie", 8, 0], ["b", "ferie", 8, 0]]);
  rotto = false;
  fireEvent.click(screen.getByRole("checkbox", { name: "Persona C" }));
  fireEvent.click(await screen.findByRole("button", { name: "Registra 1 persona" }));
  await waitFor(() => expect(chiudi).toHaveBeenCalled());
  expect(salvate()[2].p_operazione).toBe(salvate()[1].p_operazione);
});

it("«Presenti» usa le ore della scheda, senza toccare i saldi", async () => {
  m.rpc.mockImplementation(async (nome: string) => ({ error: null, data: nome === "hr_contesto_assenza_presenze" ? { orePreviste: 7.5, chiuso: false, giornata: null, richieste: [], registro: [], ferieGiorni: 0, permessiOre: 0, oreGiornaliere: 7.5 } : "ok" }));
  mostra(<RegistraPiuPersoneDialog persone={[{ id: "a", nome: "Persona", cognome: "A" }] as PersonaOggi[]} giorno="2026-12-22" onClose={vi.fn()} />);
  fireEvent.click(within(screen.getByRole("group", { name: "Tipo di registrazione" })).getByRole("button", { name: "Presenti" }));
  fireEvent.click(screen.getByRole("button", { name: "Scegli tutti" }));
  fireEvent.click(await screen.findByRole("button", { name: "Registra 1 persona" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("hr_rettifica_giornata", expect.objectContaining({ p_profilo: "a", p_stato: "presente", p_ore: 7.5, p_versione: null })));
});
