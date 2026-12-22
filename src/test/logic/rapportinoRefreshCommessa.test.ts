import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { refreshRapportinoQueries, refreshRapportinoFromOrderEvent } from "@/lib/orders/refreshRapportinoQueries";

it("approvazione/rifiuto riallineano diario, cronoprogramma, materiali e indicatori personali", () => {
  const qc = new QueryClient();
  const keys = [
    ["order-campo-rapportini", "o", "c"], ["order-diary-audit", "o", "c"],
    ["order-events", "c", "o"], ["cronoprogramma-rapportini", "o", "c"],
    ["costi-materiali-fasi", "c", "o"], ["order-material-usage", "o", "c"],
    ["campo-rapportino-gia-oggi", "c", "o", "u", "2026-10-13", "daily", true],
    ["campo-ore-gia-registrate", "o", "2026-10-13", "u"],
  ];
  const other = [
    ["order-diary-audit", "altro", "c"], ["order-events", "c", "altro"],
    ["costi-materiali-fasi", "c", "altro"], ["cronoprogramma-rapportini", "altro", "c"],
    ["campo-rapportino-gia-oggi", "c", "altro", "u", "2026-10-13", "daily", true],
  ];
  [...keys, ...other].forEach(key => qc.setQueryData(key, []));
  refreshWorkQueries(qc, "o");
  keys.forEach(key => expect(qc.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true));
  other.forEach(key => expect(qc.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(false));
  qc.clear();
});

it("non esegue richieste per le viste chiuse, le marca solo da aggiornare", () => {
  const qc = new QueryClient();
  const load = vi.fn();
  qc.setQueryDefaults(["cronoprogramma-rapportini", "o"], { queryFn: load });
  qc.setQueryData(["cronoprogramma-rapportini", "o", "c"], []);
  refreshWorkQueries(qc, "o");
  expect(load).not.toHaveBeenCalled();
  qc.clear();
});

it("la funzione mirata rispetta l'azienda e non ricarica riepiloghi globali", () => {
  const qc = new QueryClient();
  const own = [
    ["cronoprogramma-rapportini", "o", "c"], ["order-events", "c", "o"], ["order-diary-audit", "o", "c"],
    ["generale-movimenti-operazione", "c", "g", "g,o", true, true, "rapportini"],
    ["generale-movimenti-operazione", "c", "g", "g,o", true, true, "cronoprogramma"],
  ];
  const others = [["cronoprogramma-rapportini", "o", "altra"], ["order-events", "altra", "o"],
    ["order-diary-audit", "o", "altra"], ["company-costs", "c"], ["campo-rapportino-gia-oggi", "c", "altro", "u"],
    ["generale-movimenti-operazione", "altra", "g", "g,o", true, true, "rapportini"],
    ["generale-movimenti-operazione", "c", "g", "g,o", true, true, "ddt"],
    ["generale-movimenti-operazione", "c", "g", "g,xo", true, true, "rapportini"],
  ];
  [...own, ...others].forEach(key => qc.setQueryData(key, []));
  const spy = vi.spyOn(qc, "invalidateQueries");
  refreshRapportinoQueries(qc, "o", "c");
  own.forEach(key => expect(qc.getQueryState(key)?.isInvalidated).toBe(true));
  others.forEach(key => expect(qc.getQueryState(key)?.isInvalidated).toBe(false));
  expect(spy).toHaveBeenCalledOnce();
  qc.clear();
});

it("senza commessa la funzione mirata non invalida nulla", () => {
  const qc = new QueryClient(); const spy = vi.spyOn(qc, "invalidateQueries");
  refreshRapportinoQueries(qc, null, "c");
  expect(spy).not.toHaveBeenCalled(); qc.clear();
});

it("un evento rapportino della commessa riallinea le viste nella seconda sessione simulata", () => {
  const office = new QueryClient();
  const keys = [["order-campo-rapportini", "o", "c"], ["order-diary-audit", "o", "c"],
    ["cronoprogramma-rapportini", "o", "c"], ["order-material-usage", "o", "c"]];
  keys.forEach(key => office.setQueryData(key, []));
  expect(refreshRapportinoFromOrderEvent(office, "c", "o", { company_id: "c", order_id: "o", event_type: "reportino_cantiere" })).toBe(true);
  keys.forEach(key => expect(office.getQueryState(key)?.isInvalidated).toBe(true));
  office.clear();
});

it.each([
  { company_id: "altra", order_id: "o", event_type: "reportino_cantiere" },
  { company_id: "c", order_id: "altro", event_type: "reportino_cantiere" },
  { company_id: "c", order_id: "o", event_type: "documento_caricato" },
  { order_id: "o", event_type: "reportino_cantiere" },
])("non scambia un evento estraneo o incompleto per un rapportino: %j", row => {
  const qc = new QueryClient(); const spy = vi.spyOn(qc, "invalidateQueries");
  expect(refreshRapportinoFromOrderEvent(qc, "c", "o", row)).toBe(false);
  expect(spy).not.toHaveBeenCalled(); qc.clear();
});

it("aggiorna rendiconti e autonomia alla ricezione del rapportino nella sola azienda interessata", () => {
  const qc = new QueryClient();
  const proprie = [["rendiconti-giornalieri","o"], ["rendiconto-giornaliero","r","o","c"],
    ["rendiconti-azienda","c","2026-01-01"], ["consumi-materiali","scorta","c","s"]];
  const altre = [["rendiconti-giornalieri","altro"], ["rendiconto-giornaliero","r","altro","c"],
    ["rendiconto-giornaliero","r","o","altra"], ["rendiconti-azienda","altra"],
    ["consumi-materiali","scorta","altra","s"]];
  [...proprie,...altre].forEach(k => qc.setQueryData(k, []));
  refreshRapportinoFromOrderEvent(qc,"c","o",{event_type:"reportino_cantiere",company_id:"c",order_id:"o"});
  for(const k of proprie) expect(qc.getQueryState(k)?.isInvalidated).toBe(true);
  for(const k of altre) expect(qc.getQueryState(k)?.isInvalidated).toBe(false);
  qc.clear();
});

it("il rapporto aggiorna calendario, registro aziendale e singola commessa una volta senza cambiare azienda", () => {
  const qc = new QueryClient();
  const interne = [["commesse-rapportini","c"],["campo-mie-ore","c","u","2026-12"],["daily-hours","c",undefined],["daily-hours","c","o"],
    ["hr-labor-reconciliation","c"],["hr-month-closure","c"],["hr-giornate","c","2026-12-01"],["regia-rapportini","c"],["rapportini-da-approvare","c",true],["campo-presenze-rapportini","c","u"]];
  const esterne = [...interne.map(k=>[k[0],"altra",...k.slice(2)]),["daily-hours","c","altro"]];
  [...interne,...esterne].forEach(k=>qc.setQueryData(k,[]));
  refreshWorkQueries(qc,"o","c");
  interne.forEach(k=>expect(qc.getQueryState(k)?.isInvalidated).toBe(true));
  esterne.forEach(k=>expect(qc.getQueryState(k)?.isInvalidated).toBe(false));
  qc.clear();
});

it("aggiorna ore della commessa e promemoria dell'operaio della sola azienda interessata", () => {
  const qc = new QueryClient();
  const qui = [["hr-commessa-ore","o","c","u"], ["campo-rapportini-sospesi","u","c"], ["campo-rapportini-da-compilare","u","c"]];
  const fuori = [["hr-commessa-ore","o","altra","u"], ["hr-commessa-ore","altro","c","u"], ["campo-rapportini-sospesi","u","altra"]];
  [...qui,...fuori].forEach(k => qc.setQueryData(k, []));
  refreshRapportinoFromOrderEvent(qc,"c","o",{event_type:"reportino_cantiere",company_id:"c",order_id:"o"});
  for (const k of qui) expect(qc.getQueryState(k)?.isInvalidated, String(k)).toBe(true);
  for (const k of fuori) expect(qc.getQueryState(k)?.isInvalidated, String(k)).toBe(false);
  qc.clear();
});
