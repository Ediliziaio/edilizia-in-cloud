import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cercaNelMenu, GRUPPI_ADMIN, GRUPPI_MARKETING, TUTTE_LE_VOCI } from "@/config/adminNav";
import { ADMIN_SETTINGS_NAV } from "@/config/adminSettingsNav";

type Permessi = Parameters<typeof cercaNelMenu>[1];
const tutti = new Proxy({}, { get: () => true }) as Permessi;
const solo = (...p: string[]) => Object.fromEntries(p.map((x) => [x, true])) as unknown as Permessi;

/** Pagine che non si aprono da un menu: dettagli, creazioni e le schermate che servono solo al telefono. */
const FUORI_DAL_MENU: Record<string, string> = {
  menu: "è il menu del telefono",
  "aziende/nuova": "bottone «Nuova azienda»",
  "impostazioni/integrazioni/email-callback": "ci si torna dal collegamento della posta",
  "email/ai": "si apre dalla posta",
  "marketing/whatsapp-locale/campagne": "scheda di WhatsApp dal telefono",
  "marketing/whatsapp-locale/numeri": "scheda di WhatsApp dal telefono",
  "marketing/preventivi/nuovo": "bottone «Nuovo preventivo»",
};

describe("menu del superadmin", () => {
  it("ogni pagina senza parametri si raggiunge dal menu o dalle Impostazioni", () => {
    const rotte = readFileSync("src/routes/adminRoutes.tsx", "utf8").split("\n");
    const raggiungibili = new Set([...TUTTE_LE_VOCI.map((v) => v.url), ...ADMIN_SETTINGS_NAV.flatMap((g) => g.items.map((v) => v.url.split("?")[0]))]);
    const orfane = rotte.flatMap((riga) => {
      const via = /<Route\s+path="([^"]+)"/.exec(riga)?.[1]?.replace(/\/\*$/, "");
      if (!via || via === "*" || via === "/admin" || via.includes(":") || /<Navigate|Redirect/.test(riga) || via in FUORI_DAL_MENU) return [];
      return raggiungibili.has(`/admin/${via}`) ? [] : [via];
    });
    expect(orfane).toEqual([]);
  });

  it("nessuna voce doppia e ogni voce sta in un gruppo che esiste", () => {
    const url = TUTTE_LE_VOCI.map((v) => v.url);
    expect(new Set(url).size).toBe(url.length);
    const gruppi = new Set([...GRUPPI_ADMIN, ...GRUPPI_MARKETING].map((g) => g.id));
    expect(TUTTE_LE_VOCI.filter((v) => v.subcategory && !gruppi.has(v.subcategory))).toEqual([]);
  });

  it("la ricerca trova voci, impostazioni e schede interne, prima chi ha la parola nel nome", () => {
    expect(cercaNelMenu("salute", tutti)[0].url).toBe("/admin/salute");
    expect(cercaNelMenu("cron", tutti).map((v) => v.url)).toContain("/admin/salute?tab=job");
    expect(cercaNelMenu("sicurezza", tutti)[0]).toMatchObject({ url: "/admin/impostazioni/sicurezza", dove: "Impostazioni" });
    expect(cercaNelMenu("opportunita", tutti)[0].url).toBe("/admin/marketing/opportunita");
    expect(cercaNelMenu("   ", tutti)).toEqual([]);
  });

  it("non propone pagine che chi cerca non può aprire", () => {
    const suoi = solo("crm_operatore");
    expect(cercaNelMenu("a", suoi).every((v) => v.url.startsWith("/admin/marketing/") || v.dove === "Impostazioni")).toBe(true);
    expect(cercaNelMenu("piani", solo("can_manage_companies"))).toEqual([]);
    expect(cercaNelMenu("posta", solo("can_view_platform_stats")).map((v) => v.url)).not.toContain("/admin/email");
  });
});
