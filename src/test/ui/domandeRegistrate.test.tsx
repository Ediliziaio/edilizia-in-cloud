import { ContestoStatistiche, creaMetricheGuide } from "@/components/guide/statisticheGuide";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EsitoRicerca, GuidaIndicizzata } from "@/lib/guide/ricerca";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { giudizioSullaDomanda, tipoEsito, useDomandaRegistrata } from "@/components/guide/domandeRegistrate";
import { LIMITE } from "@/lib/guide/ricerca";

const guida = (id: string) => ({ id, titolo: id, percorso: "/", domande: [] as string[], faq: [], testo: "" }) as unknown as GuidaIndicizzata;
const scegli: EsitoRicerca = { tipo: "scegli", guide: [guida("a"), guida("b")] };
const chiamate = () => rpc.mock.calls.map(c => c[1] as Record<string, unknown>);

beforeEach(() => { vi.useFakeTimers(); rpc.mockReset().mockResolvedValue({ data: null, error: null }); });
afterEach(() => vi.useRealTimers());

it("registra la domanda finita, non ogni lettera, e completa la stessa riga", () => {
  const { rerender, result } = renderHook(({ d }) => useDomandaRegistrata(scegli, d, true), { initialProps: { d: "come fac" } });
  act(() => void vi.advanceTimersByTime(1000));
  rerender({ d: "come faccio una fattura" });
  act(() => void vi.advanceTimersByTime(2600));
  expect(chiamate()).toHaveLength(1);
  expect(chiamate()[0]).toMatchObject({ p_domanda: "come faccio una fattura", p_esito: "scegli", p_guide: ["a", "b"] });
  rerender({ d: "come faccio una fattura di acconto" });
  act(() => void vi.advanceTimersByTime(2600));
  expect(chiamate()[1].p_id).toBe(chiamate()[0].p_id);
  act(() => result.current("b"));
  giudizioSullaDomanda("b", false);
  giudizioSullaDomanda("un-altra", true);
  expect(chiamate().at(-1)).toMatchObject({ p_id: chiamate()[0].p_id, p_aperta: "b", p_utile: false });
  rerender({ d: "dove vedo le ferie" });
  act(() => void vi.advanceTimersByTime(2600));
  expect(chiamate().at(-1)?.p_id).not.toBe(chiamate()[0].p_id);
  expect(chiamate().at(-1)?.p_aperta).toBeUndefined();
});

it("chi ha spento i conteggi non lascia la domanda, e un errore non ferma la ricerca", () => {
  const { result } = renderHook(() => useDomandaRegistrata(scegli, "domanda da non salvare", false));
  act(() => void vi.advanceTimersByTime(5000));
  act(() => result.current("a"));
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockImplementation(() => { throw new Error("rete"); });
  const acceso = renderHook(() => useDomandaRegistrata(scegli, "altra domanda", true));
  expect(() => act(() => acceso.result.current("a"))).not.toThrow();
});

it("distingue la pagina non permessa dalla domanda da precisare", () => {
  expect(tipoEsito({ tipo: "nessuna", vicine: [], chiedi: LIMITE })).toBe("vietata");
  expect(tipoEsito({ tipo: "nessuna", vicine: [], chiedi: "Che cosa stavi facendo?" })).toBe("chiarire");
  expect(tipoEsito({ tipo: "nessuna", vicine: [] })).toBe("nessuna");
});

it("disattivare i conteggi annulla la richiesta in attesa anche se vengono riattivati", () => {
  const misure = creaMetricheGuide();
  const { result } = renderHook(() => useDomandaRegistrata(scegli, "domanda in attesa", true), {
    wrapper: ({ children }) => <ContestoStatistiche.Provider value={misure}>{children}</ContestoStatistiche.Provider>,
  });
  misure.attiva(false);
  misure.attiva(true);
  act(() => void vi.advanceTimersByTime(2600));
  result.current("a");
  expect(rpc).not.toHaveBeenCalled();
});

it("un voto non può riprendere la domanda di un’altra azienda o di una sessione cancellata", () => {
  const misure = creaMetricheGuide();
  const { result } = renderHook(() => useDomandaRegistrata(scegli, "dove cerco i documenti", true), {
    wrapper: ({ children }) => <ContestoStatistiche.Provider value={misure}>{children}</ContestoStatistiche.Provider>,
  });
  result.current("a");
  giudizioSullaDomanda("a", true, misure.sessione());
  expect(chiamate().at(-1)?.p_utile).toBe(true);
  rpc.mockClear();
  giudizioSullaDomanda("a", false, creaMetricheGuide().sessione());
  misure.attiva(false);
  misure.attiva(true);
  giudizioSullaDomanda("a", false, misure.sessione());
  expect(rpc).not.toHaveBeenCalled();
});
