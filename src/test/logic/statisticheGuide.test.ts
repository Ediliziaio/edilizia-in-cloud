import { expect, it, vi } from "vitest";
import { creaMetricheGuide } from "@/components/guide/statisticheGuide";

it("conserva solo conteggi ammessi e la somma dei tempi dei giudizi", () => {
  const misure = creaMetricheGuide();
  misure.registra("ricerca", 9000);
  misure.registra("utile", 1200);
  misure.registra("nonUtile", 1800);
  misure.registra("nonUtile", Number.NaN);
  misure.registra("testo libero" as never);
  misure.registra("__proto__" as never);
  expect(misure.leggi()).toEqual({
    attivo: true, conteggi: { ricerca: 1, utile: 1, nonUtile: 2 }, tempoFeedback: 3000,
  });
});

it("mantiene isolate le istanze, interrompe le notifiche e cancella i conteggi", () => {
  const a = creaMetricheGuide();
  const b = creaMetricheGuide();
  const avvisa = vi.fn();
  const disiscrivi = a.osserva(avvisa);
  a.registra("chat");
  disiscrivi();
  a.registra("ticket");
  expect(avvisa).toHaveBeenCalledOnce();
  expect(b.leggi().conteggi).toEqual({});
  a.attiva(false);
  a.registra("utile", 100);
  expect(a.leggi()).toEqual({ attivo: false, conteggi: {}, tempoFeedback: 0 });
});
