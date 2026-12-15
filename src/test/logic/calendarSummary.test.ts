import {describe, expect, it} from "vitest";
import {calendarSummary} from "@/lib/marketing/calendarSummary";

const today = new Date(2026, 11, 13, 12);
const visible = { start: "2026-12-13", end: "2026-12-13" };
const full = { start: "2026-12-07", end: "2026-12-14" };
const apt = (id: string, start: string, end: string | null) => ({
  id, assigned_to: "venditore", appointment_time: start, appointment_end_time: end,
  appointment_date: visible.start, status: "confermato",
});
describe("Riepilogo calendario commerciale", () => {
  it("riconosce due appuntamenti contenuti nel primo e non quello adiacente", () => {
    const rows = [apt("a","08:00","12:00"), apt("b","09:00","10:00"), apt("c","11:30",null), apt("d","12:00","13:00")];
    expect(calendarSummary(rows, visible, full, 30, today).conflictIds).toEqual(new Set(["a","b","c"]));
  });
  it("separa la giornata dai giorni precaricati senza includere blocchi o annullati", () => {
    const rows = [apt("a","08:00","12:00"), {...apt("b","08:00","10:00"),status:"annullato"},
      {...apt("c","09:00","12:00"),is_blocked_slot:true}, {...apt("d","10:00","11:00"),assigned_to:null},
      {...apt("e","10:00","11:00"),appointment_date:"2026-12-12",assigned_to:null}];
    expect(calendarSummary(rows,visible,full,30,today)).toMatchObject({visible:2, todayCount:2, weekCount:3, conflicts:0, unassigned:1});
  });
  it("non inventa zeri per i periodi non caricati", () => {
    expect(calendarSummary([],visible,visible,30,today)).toMatchObject({todayCount:0, weekCount:null});
    expect(calendarSummary([],visible,visible,30,new Date(2027,0,1)).todayCount).toBeNull();
  });
});

it("distingue gli appuntamenti in conflitto terminati da quelli futuri", () => {
  const rows = [apt("a","10:50","11:20"), apt("b","10:50","11:20")];
  expect(calendarSummary(rows, visible, full, 30, today)).toMatchObject({conflicts:2, pastConflicts:2});
  expect(calendarSummary(rows, visible, full, 30, new Date(2026,11,13,10))).toMatchObject({conflicts:2, pastConflicts:0});
});
