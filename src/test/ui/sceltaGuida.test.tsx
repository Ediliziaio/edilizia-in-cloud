import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSceltaGuida } from "@/components/guide/useSceltaGuida";
import { LIMITE, type creaRicerca, type EsitoRicerca, type GuidaIndicizzata } from "@/lib/guide/ricerca";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

const guida = (id: string) => ({ id, titolo: `Guida ${id}` }) as unknown as GuidaIndicizzata;
const [a, b, c] = ["a", "b", "c"].map(guida);
const incerto: EsitoRicerca = { tipo: "scegli", guide: [a, b] };
const motore = { candidate: () => [a, b, c], trova: (id: string) => [a, b, c].find(g => g.id === id) } as unknown as ReturnType<typeof creaRicerca>;
const aspetta = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.useFakeTimers(); invoke.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

it("mostra subito la ricerca, poi mette davanti la guida scelta", async () => {
  invoke.mockResolvedValue({ data: { scelte: [2] }, error: null });
  const { result } = renderHook(() => useSceltaGuida(incerto, motore, "domanda numero uno"));
  expect(result.current).toBe(incerto);
  expect(invoke).not.toHaveBeenCalled();
  await aspetta(900);
  expect(result.current).toEqual({ tipo: "scegli", guide: [c, a, b] });
});

it("una chiamata sola mentre si scrive, e nessuna per la stessa domanda", async () => {
  invoke.mockResolvedValue({ data: { scelte: [1] }, error: null });
  const { rerender } = renderHook(({ d }) => useSceltaGuida(incerto, motore, d), { initialProps: { d: "come mando" } });
  await aspetta(300); rerender({ d: "come mando il" });
  await aspetta(300); rerender({ d: "come mando il sollecito" });
  await aspetta(900);
  expect(invoke).toHaveBeenCalledTimes(1);
  rerender({ d: "come mando altro" }); rerender({ d: "come mando il sollecito" });
  await aspetta(900);
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("se non risponde o dà errore resta la ricerca di prima", async () => {
  invoke.mockRejectedValueOnce(new Error("rete")).mockResolvedValueOnce({ data: { scelte: null }, error: null });
  const { result, rerender } = renderHook(({ d }) => useSceltaGuida(incerto, motore, d), { initialProps: { d: "prima prova rotta" } });
  await aspetta(900);
  expect(result.current).toBe(incerto);
  rerender({ d: "seconda prova rotta" });
  await aspetta(900);
  expect(result.current).toBe(incerto);
});

it("se la ricerca ha già risposto non chiama nessuno", async () => {
  const trovata: EsitoRicerca = { tipo: "trovata", guida: a, altre: [] };
  renderHook(() => useSceltaGuida(trovata, motore, "come faccio una fattura"));
  await aspetta(2000);
  expect(invoke).not.toHaveBeenCalled();
});

it("la pagina che ricrea il motore a ogni disegno riceve la scelta e poi sta ferma", async () => {
  invoke.mockResolvedValue({ data: { scelte: [2] }, error: null });
  let disegni = 0;
  const { result, rerender } = renderHook(() => { disegni++; return useSceltaGuida({ ...incerto }, { ...motore }, "motore sempre nuovo"); });
  await aspetta(500); rerender(); // Un aggiornamento qualsiasi non fa ripartire l'attesa.
  await aspetta(400);
  expect(result.current).toEqual({ tipo: "scegli", guide: [c, a, b] });
  const fermi = disegni;
  await aspetta(5000);
  expect(disegni).toBe(fermi);
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("se la guida più adatta non si può più aprire lo dice, e mostra solo le altre scelte aperte", async () => {
  invoke.mockResolvedValue({ data: { scelte: [2, 1] }, error: null });
  let ammesse = [a, b, c];
  const { result, rerender } = renderHook(() => useSceltaGuida({ ...incerto }, { candidate: () => ammesse, trova: (id: string) => ammesse.find(g => g.id === id) } as unknown as typeof motore, "permesso tolto"));
  await aspetta(900);
  expect(result.current).toEqual({ tipo: "scegli", guide: [c, b, a] });
  ammesse = [a, b]; rerender();
  expect(result.current).toEqual({ tipo: "nessuna", vicine: [b], chiedi: LIMITE });
});

it("cerca in tutto l'archivio: la pagina chiusa si dice, e non si propone una guida sbagliata", async () => {
  const candidate = vi.fn((_d: string, _n: number, tutte?: GuidaIndicizzata[]) => tutte ?? [a, b]);
  const limitato = { candidate, trova: (id: string) => [a, b].find(g => g.id === id) } as unknown as typeof motore;
  const tutte = [a, b, c];
  invoke.mockResolvedValueOnce({ data: { scelte: [2] }, error: null }).mockResolvedValueOnce({ data: { scelte: [1, 2] }, error: null });
  const { result, rerender } = renderHook(({ d }) => useSceltaGuida(incerto, limitato, d, tutte), { initialProps: { d: "la pagina chiusa" } });
  await aspetta(900);
  expect(result.current).toEqual({ tipo: "nessuna", vicine: [], chiedi: LIMITE });
  // Se la più adatta si apre, quella chiusa sparisce e basta.
  rerender({ d: "la pagina aperta" });
  await aspetta(900);
  expect(result.current).toEqual({ tipo: "scegli", guide: [b, a] });
});

it("se la domanda ora richiede un chiarimento ignora anche la risposta AI in volo", async () => {
  let rispondi!: (dati: unknown) => void;
  invoke.mockReturnValueOnce(new Promise(resolve => { rispondi = resolve; }));
  const avviso: EsitoRicerca = { tipo: "nessuna", vicine: [], chiedi: "Stai verificando le voci di un bando?" };
  const { result, rerender } = renderHook(({ gara }) => useSceltaGuida(
    gara ? avviso : incerto, motore, gara ? "caricare il computo di gara" : "caricare il computo"
  ), { initialProps: { gara: false } });
  await aspetta(900);
  rerender({ gara: true });
  await act(async () => { rispondi({ data: { scelte: [2] }, error: null }); });
  await aspetta(900);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(result.current).toBe(avviso);
});

it("isola le risposte già pronte e in arrivo quando cambia profilo o catalogo", async () => {
  let rispondi!: (dati: unknown) => void;
  invoke.mockResolvedValueOnce({ data: { scelte: [2] } })
    .mockReturnValueOnce(new Promise(resolve => { rispondi = resolve; }))
    .mockResolvedValueOnce({ data: { scelte: [1] } });
  const catalogo = [a, b, c];
  const { result, rerender } = renderHook(({ profilo, tutte }) =>
    useSceltaGuida(incerto, motore, "stessa domanda", tutte, profilo),
    { initialProps: { profilo: "ufficio", tutte: catalogo } });
  await aspetta(900);
  expect(result.current).toEqual({ tipo: "scegli", guide: [c, a, b] });
  rerender({ profilo: "campo", tutte: catalogo });
  expect(result.current).toBe(incerto);
  await aspetta(900);
  rerender({ profilo: "campo", tutte: [...catalogo] });
  await act(async () => { rispondi({ data: { scelte: [2] } }); });
  expect(result.current).toBe(incerto);
  await aspetta(900);
  expect(invoke).toHaveBeenCalledTimes(3);
  expect(result.current).toEqual({ tipo: "scegli", guide: [b, a] });
});
