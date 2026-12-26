import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StatoPiano } from "@/lib/impostazioni/pianoImpostazioni";
import { buildSettingsGroups } from "@/lib/impostazioni/navigazioneImpostazioni";
import { indirizzoSpento, SEZIONI, sezioneDiIndirizzo, sezioneNelPiano } from "@/lib/sezioni/catalogo";
import { macroAreas } from "@/lib/sidebarConfig";

const voci = macroAreas.flatMap((a) => a.items);
const piano = (p: Partial<StatoPiano>): StatoPiano => ({ tuttoVisibile: false, pianoLimitato: false, moduloIncluso: () => false, livelloFunzione: () => "disabled", ...p });

describe("sezioni che un'azienda può spegnere", () => {
  it("nomi unici, accettati dal database, e ognuna toglie davvero qualcosa dal menu", () => {
    expect(new Set(SEZIONI.map((s) => s.id)).size).toBe(SEZIONI.length);
    for (const s of SEZIONI) {
      expect(s.id).toMatch(/^[a-z_]{2,40}$/);
      if (s.id !== "provvigioni") expect(voci.some((v) => sezioneDiIndirizzo(v.url)?.id === s.id), s.id).toBe(true);
    }
  });

  it("le pagine su cui poggia il resto non si spengono, nemmeno spegnendo tutto", () => {
    const tutte = new Set(SEZIONI.map((s) => s.id));
    for (const url of ["/azienda/attivita", "/azienda/ordini", "/azienda/ordini?tab=programmazione", "/azienda/clienti", "/azienda/documenti", "/azienda/impostazioni", "/azienda/impostazioni/sezioni", "/azienda/marketing/preventivi"])
      expect(indirizzoSpento(url, tutte), url).toBe(false);
  });

  it("render e planimetrie si spengono separati, sottopagine e impostazioni comprese", () => {
    const render = new Set(["render"]), piante = new Set(["planimetrie"]);
    expect(indirizzoSpento("/azienda/render/bagno/new", render)).toBe(true);
    expect(indirizzoSpento("/azienda/impostazioni/catalogo-render", render)).toBe(true);
    expect(indirizzoSpento("/azienda/planimetrie/abc", render)).toBe(false);
    expect(indirizzoSpento("/azienda/render/planimetrie/abc", render)).toBe(false);
    expect(indirizzoSpento("/azienda/render/planimetrie/abc", piante)).toBe(true);
    expect(indirizzoSpento("/azienda/render", piante)).toBe(false);
  });

  it("un nome che comincia uguale non basta", () => {
    expect(sezioneDiIndirizzo("/azienda/rendering")).toBeUndefined();
    expect(sezioneDiIndirizzo("/azienda/marketing/email/campagna/1")?.id).toBe("email_marketing");
    expect(sezioneDiIndirizzo("/azienda/email")).toBeUndefined();
  });

  it("il piano comanda: ciò che non è compreso non ha l'interruttore", () => {
    const render = SEZIONI.find((s) => s.id === "render")!;
    expect(sezioneNelPiano(render, piano({}))).toBe(false);
    expect(sezioneNelPiano(render, piano({ livelloFunzione: (f) => (f === "render_ai" ? "enabled" : "disabled") }))).toBe(true);
    expect(sezioneNelPiano(render, piano({ tuttoVisibile: true }))).toBe(true);
  });

  it("le impostazioni collegate esistono", () => {
    const menu = buildSettingsGroups(true, { isAdmin: true } as never, piano({ tuttoVisibile: true }), false).flatMap((g) => g.items.map((i) => i.to));
    for (const i of SEZIONI.flatMap((s) => s.impostazioni ?? [])) expect(menu).toContain(`/azienda/impostazioni/${i}`);
  });

  it("menu, telefono, ricerca e impostazioni passano dallo stesso filtro; la pagina dalla guardia", () => {
    for (const f of ["components/layouts/CompanyLayout.tsx", "hooks/useVociTelefono.ts", "components/CommandPalette.tsx", "hooks/useGruppiImpostazioni.ts", "hooks/useVociImpostazioni.ts"])
      expect(readFileSync(`src/${f}`, "utf8"), f).toContain("urlSpento(");
    expect(readFileSync("src/components/layouts/CompanyLayout.tsx", "utf8")).toContain("sezioni.urlSpento(location.pathname) ? <SezioneSpenta />");
  });
});
