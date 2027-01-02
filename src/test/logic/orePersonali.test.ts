import { afterEach, expect, it, vi } from "vitest";
import { calcolaOreLavorate, riepilogoMese } from "@/hooks/useTimbratura";
import type { HrTimbratura } from "@/types/hr";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));

function evento(tipo: HrTimbratura["tipo"], ora: string, giorno = "2026-01-02") {
  return { tipo, timestamp: giorno + "T" + ora + ":00+01:00", data_evento: giorno } as HrTimbratura;
}
afterEach(() => { vi.useRealTimers(); });

it("ferma il conteggio in pausa anche se si esce senza riprendere", () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-01-02T14:00:00+01:00"));
  const pausa = [evento("entrata", "08:00"), evento("inizio_pausa", "12:00")];
  expect(calcolaOreLavorate(pausa)).toBe(4);
  expect(calcolaOreLavorate([...pausa, evento("uscita", "14:00")])).toBe(4);
  expect(calcolaOreLavorate([...pausa, evento("fine_pausa", "13:00")])).toBe(5);
});

it("somma i turni separati e sottrae le pause", () => {
  expect(calcolaOreLavorate([
    evento("entrata", "08:00"), evento("pausa_inizio", "10:00"), evento("pausa_fine", "10:30"),
    evento("uscita", "12:00"), evento("entrata", "14:00"), evento("uscita", "17:00"),
  ])).toBe(6.5);
});

it("a mezzanotte italiana non prolunga il turno di ieri senza uscita", () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-01-02T00:30:00+01:00"));
  const mese = riepilogoMese([evento("entrata", "08:00", "2026-01-01"), evento("entrata", "00:00")], 8);
  expect(mese.ore).toBe(0.5);
  expect(mese.oreInPiu).toBe(0);
});
