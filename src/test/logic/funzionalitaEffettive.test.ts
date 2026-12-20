import { expect, it } from "vitest";
import { accessoEffettivo, nomeCategoria } from "@/lib/admin/funzionalitaEffettive";
import { fineGiornata, perInputData, perInputDataOra } from "@/lib/admin/dataOraLocale";

const flag = { default_value: true, plans_included: ["pro"] };
const eccezione = { access_level: "disabled", is_enabled: false, expires_at: null as string | null };
const regolaPiano = { access_level: "preview", is_enabled: false };

it("segue la precedenza del database: eccezione, impostazione del piano, piani inclusi, base", () => {
  expect(accessoEffettivo({ flag, eccezione, regolaPiano, pianoSlug: "pro" })).toEqual({ livello: "disabled", fonte: "eccezione" });
  expect(accessoEffettivo({ flag, regolaPiano, pianoSlug: "pro" })).toEqual({ livello: "preview", fonte: "piano" });
  expect(accessoEffettivo({ flag: { ...flag, default_value: false }, pianoSlug: "pro" })).toEqual({ livello: "enabled", fonte: "piano" });
  expect(accessoEffettivo({ flag, pianoSlug: "starter" })).toEqual({ livello: "enabled", fonte: "base" });
});

it("un'eccezione scaduta lascia decidere il piano", () => {
  const scaduta = { ...eccezione, expires_at: "2000-01-01T00:00:00Z" };
  expect(accessoEffettivo({ flag, eccezione: scaduta, regolaPiano, pianoSlug: "pro" }).fonte).toBe("piano");
});

it("una categoria sconosciuta non diventa «Core»", () => {
  expect(nomeCategoria("modulo_vendita")).toBe("Moduli di vendita");
  expect(nomeCategoria("nuova")).toBe("nuova");
});

it("le scadenze fanno andata e ritorno senza spostarsi", () => {
  const iso = new Date(2026, 11, 31, 18, 30).toISOString();
  expect(perInputDataOra(iso)).toBe("2026-12-31T18:30");
  expect(new Date(perInputDataOra(iso)).toISOString()).toBe(iso);
  expect(perInputData(fineGiornata("2026-12-31"))).toBe("2026-12-31");
  expect(new Date(fineGiornata("2026-12-31")).getHours()).toBe(23);
});
