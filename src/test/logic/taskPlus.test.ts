import { describe, it, expect } from "vitest";
import { quickIntent } from "@/lib/attivita/quickIntent";
import { critical, deadlineFor } from "@/lib/attivita/taskPlus";
import {
  capacity,
  indicators,
  proposals,
  type Signal,
} from "@/lib/attivita/taskControl";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { DEFAULT_TASK_STATUS_DEFINITIONS } from "@/lib/taskStatuses";

const today = "2026-12-21";
const item = (id: string, due_date = today) => ({
  id,
  planned_start: today,
  due_date,
});
describe("Pianificazione attività", () => {
  it("capisce date e priorità in entrambi gli ordini", () => {
    expect(quickIntent("Chiamare Mario domani urgente", today)).toEqual({
      title: "Chiamare Mario",
      due: "2026-12-22",
      priority: "urgente",
      parsed: true,
    });
    expect(quickIntent("Posa priorità alta entro 1/1/2027", today).title).toBe(
      "Posa",
    );
    expect(quickIntent("Posa tra 15 giorni", today).due).toBe("2027-01-05");
  });
  it("conserva testo letterale e date impossibili", () => {
    expect(quickIntent("Posa domani", today, true).parsed).toBe(false);
    expect(quickIntent("Posa 31/02/2027", today).parsed).toBe(false);
  });
  it("slitta a lunedì e salta Pasquetta", () => {
    expect(deadlineFor(today, 4, true)).toBe("2026-12-28");
    expect(deadlineFor(today, 4, false)).toBe("2026-12-25");
    expect(deadlineFor("2026-04-04", 0, true)).toBe("2026-04-07");
  });
  it("calcola il margine del ramo più corto", () => {
    const res = critical(
      [item("a"), item("b", "2026-12-23"), item("c"), item("d")],
      [
        ["a", "b"],
        ["a", "c"],
        ["c", "d"],
        ["b", "d"],
        ["x", "a"],
      ],
    );
    expect(res?.days).toBe(5);
    expect(res?.slack.get("c")).toBe(2);
    expect(res?.slack.get("a")).toBe(0);
    expect(res?.missing).toBe(1);
  });
  it("non genera un percorso con cicli", () =>
    expect(
      critical(
        [item("a"), item("b")],
        [
          ["a", "b"],
          ["b", "a"],
        ],
      ),
    ).toBeNull());
  const profile = {
    id: "p",
    user_id: "u",
    giorni_lavorativi: ["Lun", "Mar", "Mer", "Gio", "Ven"],
    ore_giornaliere: 8,
  };
  const leave = {
    user_id: "u",
    profilo_id: null as string | null,
    data_inizio: today,
    data_fine: today,
    ore_richieste: 2,
  };
  it("detrae ore lavorate e permessi dalle settimane festive", () => {
    expect(
      capacity(
        profile,
        today,
        [leave],
        [{ profilo_id: "p", data: today, ore_previste: 8, ore_lavorate: 3 }],
      ),
    ).toEqual({ absent: true, weeks: [27, 32] });
  });
  it("non inventa orari assenti", () =>
    expect(
      capacity({ ...profile, giorni_lavorativi: null }, today, [], []).weeks,
    ).toBeNull());
  it("distingue arretrati, ore e chiusure nel fuso italiano", () => {
    const rows = [
      {
        ...item("x", "2026-12-18"),
        estimated_hours: 6,
        actual_hours: 2,
        status: "da_fare",
      },
      {
        ...item("y"),
        completed_at: "2026-12-20T23:30:00Z",
        actual_hours: 5,
        status: "completata",
      },
    ] as DashboardTask[];
    const g = indicators(
      rows,
      DEFAULT_TASK_STATUS_DEFINITIONS,
      today,
      1,
      () => "squadra",
    )[0][1];
    expect(g).toMatchObject({
      planned: 1,
      finished: 1,
      actual: 5,
      onPlan: 1,
      unknown: 1,
      load: [4, 0],
    });
    expect(g.late).toHaveLength(1);
  });
  it("propone solo eventi configurati e ignora bozze già salvate", () => {
    const signals: Signal[] = [
      { when: "materials", order: "id", label: "C1" },
      { when: "closed", order: "id", label: "C2" },
    ];
    const rules = [
      { when: "materials" as const, owner: "u", days: 2, title: "Posa" },
    ];
    expect(proposals(signals, rules, [], today)).toMatchObject([
      { title: "Posa · C1", due: "2026-12-23" },
    ]);
    expect(
      proposals(
        signals,
        rules,
        [{ title: "Posa · C1", order_id: "id" } as DashboardTask],
        today,
      ),
    ).toHaveLength(0);
  });
});

it("prevede il carico per trenta giorni senza contare due volte le scadenze di confine",()=>{
 const rows=["2026-12-27","2026-12-28","2027-01-04","2027-01-19","2027-01-20"].map((due_date,i)=>({id:String(i),due_date,status:"da_fare",estimated_hours:2,actual_hours:1})) as DashboardTask[];
 expect(indicators(rows,DEFAULT_TASK_STATUS_DEFINITIONS,"2026-12-21",7,()=>"u",30)[0][1].load).toEqual([1,1,2]);
});

it("separa i carichi a 30, 60 e 90 giorni e segnala stime mancanti",()=>{
 const rows=["2027-01-30","2027-01-31","2027-03-01","2027-03-02","2027-03-31","2027-04-01",null].map((due_date,i)=>({id:String(i),due_date,status:"da_fare",estimated_hours:1})) as DashboardTask[];
 const stats=indicators(rows,DEFAULT_TASK_STATUS_DEFINITIONS,"2027-01-01",7,()=>"u",90)[0][1];
 expect(stats.load).toEqual([0,0,1,2,2]);
 expect(stats.incomplete).toBe(1);
});

it("evita di unire titoli uguali di commesse o scadenze diverse",async()=>{
 const {possibleDuplicates}=await import("@/lib/attivita/taskControl");
 const a={title:"Posa  porta",order_id:"A",due_date:"2027-01-01"} as DashboardTask;
 const b={...a,title:" posa porta "};
 expect(possibleDuplicates([a,b,{...b,order_id:"B"},{...a,due_date:null}])).toEqual([[a,b]]);
});
