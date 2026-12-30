import { expect, it } from "vitest";
import { comandoLocale } from "@/lib/silvio/comandiLocali";
import { prioritaAvvisi } from "@/lib/silvio/prioritaAvvisi";
import { sogliaRisposta } from "@/components/admin/support/supportInbox";

it.each(["crediti aperti", "incassi scaduti", "pagamenti del mese", "ddt", "nuova commessa", "apri attività", "assistenza"])(
  "controlla autorizzazioni anche per %s", testo => {
    expect(comandoLocale(testo, {})).toBeNull();
    expect(comandoLocale(testo, { scadenze:true, ordini:true, creazione:true, attivita:true, assistenza:true })).toBeTruthy();
  });
it("non interpreta negazioni, azioni composte e varianti ambigue", () => {
  expect(comandoLocale("non aprire ddt", { ordini:true })).toBeNull();
  expect(comandoLocale("ddt e nuova commessa", { ordini:true, creazione:true })).toBeNull();
  expect(comandoLocale("Quali pagamenti sono previsti questo mese?", { scadenze:true })?.url).toContain("vista=da_pagare");
});
it("privilegia avvisi urgenti e non mostra duplicati, scaduti o avvisi di colleghi", () => {
  const a = { id:"x", severity:"info" as const, dedup_key:"stesso", target_user_id:null as string | null, expires_at:null as string | null, created_at:"2026-01-03" };
  const elenco = prioritaAvvisi([a, { ...a, id:"c", severity:"critical" }, { ...a, id:"w", dedup_key:"w", severity:"warning" },
    { ...a, dedup_key:"altro", target_user_id:"u2" }, { ...a, dedup_key:"ieri", expires_at:"2026-01-02" }], "u1", 3, Date.parse("2026-01-03"));
  expect(elenco.map(e => e.id)).toEqual(["c","w"]);
});
it("distingue due richieste della stessa impresa al limite delle quattro ore", () => {
  const ora = Date.parse("2026-01-01T04:00:00Z");
  expect(sogliaRisposta("2026-01-01T00:00:00Z", ora)?.oltre).toBe(true);
  expect(sogliaRisposta("2026-01-01T00:00:30Z", ora)?.testo).toBe("1 min alla soglia");
  expect(sogliaRisposta("", ora)).toBeNull();
});
