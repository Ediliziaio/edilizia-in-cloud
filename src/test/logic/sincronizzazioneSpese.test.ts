import { QueryClient, QueryObserver, focusManager, onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sincronizzazioneSpese } from "@/lib/costi/sincronizzazioneSpese";
import { refreshExpenseQueries, refreshFinancialQueries } from "@/lib/orders/financialRefresh";

const chiavi = [
  ["campo-mie-spese", "costi", "azienda", "persona"],
  ["campo-mie-spese", "persona", "azienda"],
  ["ufficio-spese-cantiere", "azienda"],
  ["note-spese", "azienda"],
  ["note-spese", "azienda", "dettaglio", "nota"],
  ["spese-ricevute", "azienda"],
];
const chiudi: Array<() => void> = [];
beforeEach(() => {
  vi.useFakeTimers();
  focusManager.setFocused(true);
  onlineManager.setOnline(true);
});
afterEach(() => {
  chiudi.splice(0).forEach(stop => stop());
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

async function sessioni(queryKey: string[]) {
  const desktop = new QueryClient();
  const telefono = new QueryClient();
  telefono.mount();
  let stato = "inviata";
  const leggi = vi.fn(async () => stato);
  const lettore = new QueryObserver(telefono, {
    queryKey, queryFn: leggi, staleTime: Infinity, ...sincronizzazioneSpese,
  });
  const stop = lettore.subscribe(() => {});
  chiudi.push(() => { stop(); telefono.unmount(); telefono.clear(); desktop.clear(); });
  await vi.advanceTimersByTimeAsync(0);
  return {
    leggi, stop, telefono,
    stato: () => telefono.getQueryData(queryKey),
    salva: async (nuovo: string) => {
      stato = nuovo;
      // Nessun BroadcastChannel condiviso fra i due dispositivi.
      await refreshExpenseQueries(desktop, false);
    },
  };
}

it.each(chiavi)("senza segnale locale %s segue approvazione e rimborso", async (...key) => {
  const s = await sessioni(key);
  await s.salva("approvata");
  expect(s.stato()).toBe("inviata");
  await vi.advanceTimersByTimeAsync(15_000);
  expect(s.stato()).toBe("approvata");
  await s.salva("rimborsata");
  await vi.advanceTimersByTimeAsync(15_000);
  expect(s.stato()).toBe("rimborsata");
  s.stop();
  await vi.advanceTimersByTimeAsync(45_000);
  expect(s.leggi).toHaveBeenCalledTimes(3);
});

it.each(chiavi)("il segnale finanziario aggiorna subito %s", async (...key) => {
  const s = await sessioni(key);
  await s.salva("rimborsata");
  refreshFinancialQueries(s.telefono, false);
  await vi.advanceTimersByTimeAsync(0);
  expect(s.stato()).toBe("rimborsata");
});

it("sospende in background e offline, riallinea al ritorno", async () => {
  const s = await sessioni(chiavi[1]);
  focusManager.setFocused(false);
  await s.salva("approvata");
  await vi.advanceTimersByTimeAsync(45_000);
  expect(s.leggi).toHaveBeenCalledTimes(1);
  focusManager.setFocused(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(s.stato()).toBe("approvata");
  onlineManager.setOnline(false);
  await s.salva("rimborsata");
  await vi.advanceTimersByTimeAsync(45_000);
  expect(s.leggi).toHaveBeenCalledTimes(2);
  onlineManager.setOnline(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(s.stato()).toBe("rimborsata");
});
