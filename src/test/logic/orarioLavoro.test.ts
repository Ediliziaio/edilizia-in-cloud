import { it, expect } from "vitest";
import { normalizzaOrario } from "@/lib/personale/orarioLavoro";
const schedule={orario_inizio:"07:00",orario_fine:"16:00",pausa_pranzo_inizio:"12:00",pausa_pranzo_fine:"13:00"};
it("derives eight net hours from 7–16 with an hour of lunch",()=>{
  expect(normalizzaOrario(schedule)).toEqual({ore_giornaliere:8,pausa_pranzo_minuti:60});
  expect(normalizzaOrario({...schedule,pausa_pranzo_fine:"12:30"})).toEqual({ore_giornaliere:8.5,pausa_pranzo_minuti:30});
});
it("rejects incomplete or out of shift pauses and preserves unspecified schedules",()=>{
  expect(()=>normalizzaOrario({...schedule,pausa_pranzo_fine:null})).toThrow();
  expect(()=>normalizzaOrario({...schedule,pausa_pranzo_fine:"17:00"})).toThrow();
  expect(normalizzaOrario({})).toEqual({});
  expect(normalizzaOrario({orario_inizio:"07:00",orario_fine:"16:00",pausa_pranzo_minuti:60})).toEqual({ore_giornaliere:8});
});
