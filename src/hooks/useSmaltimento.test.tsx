import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSmaltimento } from "./useCentroArretrati";
import { arretrato } from "@/test/fixtures/arretrati";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const V = ["a", "b", "c"].map((id) => arretrato(id));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const prova = (onGiaFatto = vi.fn()) => ({ ...renderHook(({ voci }) => useSmaltimento(voci, onGiaFatto), { initialProps: { voci: V } }), onGiaFatto });

it("controllato uno passa al prossimo, e conta anche prima che l'elenco si rilegga", () => {
  const { result, rerender, onGiaFatto } = prova();
  act(() => result.current.avvia(["a", "b", "c"]));
  expect(result.current).toMatchObject({ corrente: "a", successivo: "b", totale: 3, verificati: 0, rimasti: 3 });
  act(() => result.current.fatto("a"));
  expect(result.current).toMatchObject({ corrente: "b", verificati: 1, rimasti: 2 });
  rerender({ voci: V.slice(1) });
  act(() => { vi.advanceTimersByTime(3000); });
  expect(result.current).toMatchObject({ corrente: "b", verificati: 1, rimasti: 2 });
  expect(onGiaFatto, "l'ho controllato io, non un collega").not.toHaveBeenCalled();
});
it("saltato resta arretrato: alla fine non si ripropone da solo, ma si riprende da lì", () => {
  const { result } = prova();
  act(() => result.current.avvia(["a", "b", "c"]));
  act(() => result.current.salta());
  act(() => result.current.fatto("b"));
  act(() => result.current.fatto("c"));
  expect(result.current).toMatchObject({ corrente: null, avviato: true, saltati: 1, verificati: 2, rimasti: 1 });
  act(() => result.current.riprendi());
  expect(result.current.corrente).toBe("a");
});
it("se lo controlla un collega passa avanti e lo dice, senza contarlo due volte", () => {
  const { result, rerender, onGiaFatto } = prova();
  act(() => result.current.avvia(["a", "b", "c"]));
  rerender({ voci: V.slice(1) });
  expect(result.current.voce?.id, "resta a schermo mentre si capisce chi è stato").toBe("a");
  act(() => { vi.advanceTimersByTime(1600); });
  expect(onGiaFatto).toHaveBeenCalledTimes(1);
  expect(result.current).toMatchObject({ corrente: "b", verificati: 1, rimasti: 2 });
});
it("la mia conferma riletta prima della risposta non passa per quella di un collega", () => {
  const { result, rerender, onGiaFatto } = prova();
  act(() => result.current.avvia(["a", "b", "c"]));
  rerender({ voci: V.slice(1) });
  act(() => { vi.advanceTimersByTime(400); });
  act(() => result.current.fatto("a"));
  act(() => { vi.advanceTimersByTime(3000); });
  expect(onGiaFatto).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ corrente: "b", verificati: 1 });
});
it("un salvataggio fallito non tocca niente; interrotto si riprende dal primo rimasto; finito il giro non resta aperto", () => {
  const { result } = prova();
  act(() => result.current.avvia(["a", "b"]));
  expect(result.current.corrente).toBe("a");
  act(() => result.current.interrompi());
  expect(result.current).toMatchObject({ corrente: null, avviato: true, verificati: 0 });
  act(() => result.current.riprendi());
  act(() => result.current.fatto("a"));
  act(() => result.current.fatto("b"));
  expect(result.current).toMatchObject({ corrente: null, avviato: false, verificati: 2, rimasti: 0 });
});
