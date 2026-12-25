import { describe, expect, it } from "vitest";
import { accavallatiPersona, dividiGiorno, oreGriglia, orarioSpostato } from "@/lib/calendar/griglia";
import type { CalendarEvent } from "@/lib/calendar/events";

const G = "2026-10-14";
const app = (id: string, da: string | null, a: string | null, persona: string | null) =>
  ({ type: "appointment", appointment: { id, appointment_date: G, appointment_time: da, appointment_end_time: a, assigned_to: persona } }) as unknown as CalendarEvent;

describe("Griglia oraria del calendario", () => {
  it("nessun evento va perso: chi non ha l'ora finisce in «Tutto il giorno»", () => {
    const { conOra, tuttoIlGiorno } = dividiGiorno([app("1", "09:00:00", "10:30:00", "a"), app("2", null, null, "a"), app("3", "11:00", null, "a")], G);
    expect(conOra.map((b) => [b.da, b.a])).toEqual([[540, 630], [660, 720]]);
    expect(tuttoIlGiorno).toHaveLength(1);
  });
  it("segna solo gli impegni della stessa persona che si toccano davvero", () => {
    const { conOra } = dividiGiorno([app("1", "09:00", "10:00", "a"), app("2", "09:30", "11:00", "a"), app("3", "09:30", "10:00", "b"), app("4", "11:00", "12:00", "a"), app("5", "09:00", "12:00", null)], G);
    const insieme = accavallatiPersona(conOra);
    expect([...insieme.keys()].sort()).toEqual([conOra[0].chiave, conOra[1].chiave].sort());
  });
  it("le ore si allargano solo se serve", () => {
    expect(oreGriglia([])).toEqual({ inizio: 6, fine: 21 });
    expect(oreGriglia([{ da: 5 * 60, a: 22 * 60 + 10 }])).toEqual({ inizio: 5, fine: 23 });
  });
  it("lo spostamento va a quarti d'ora, tiene la durata e non esce dal giorno", () => {
    expect(orarioSpostato("09:00:00", "10:30:00", 38)).toEqual({ inizio: "09:45", fine: "11:15" });
    expect(orarioSpostato("09:00", null, -60)).toEqual({ inizio: "08:00", fine: null });
    expect(orarioSpostato("01:00", "02:00", -300)).toEqual({ inizio: "00:00", fine: "01:00" });
    expect(orarioSpostato("22:00", "23:00", 300).fine).toBe("23:59");
  });
});
