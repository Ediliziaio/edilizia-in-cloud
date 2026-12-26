import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cercaNelMenu, eImpostazione, GRUPPI_ADMIN, madreDi, paginaDi, TUTTE_LE_VOCI, vociDelMenu } from "@/config/adminNav";
import { ADMIN_SETTINGS_NAV, vociImpostazioni } from "@/config/adminSettingsNav";
import { schedeDellaVoce } from "@/config/schedeVoce";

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
      if (!via || via === "*" || via === "/admin" || via.includes(":") || /<Navigate|Redirect|<RimandoAndamento/.test(riga) || via in FUORI_DAL_MENU) return [];
      return raggiungibili.has(`/admin/${via}`) ? [] : [via];
    });
    expect(orfane).toEqual([]);
  });

  it("nessuna voce doppia e ogni voce sta in un gruppo che esiste", () => {
    const url = TUTTE_LE_VOCI.map((v) => v.url);
    expect(new Set(url).size).toBe(url.length);
    const nomi = vociDelMenu(TUTTE_LE_VOCI, tutti).map((v) => v.title);
    expect(new Set(nomi).size).toBe(nomi.length);
    const gruppi = new Set(GRUPPI_ADMIN.map((g) => g.id));
    expect(TUTTE_LE_VOCI.filter((v) => v.subcategory && !gruppi.has(v.subcategory))).toEqual([]);
  });

  it("la ricerca trova voci, impostazioni e schede interne, prima chi ha la parola nel nome", () => {
    expect(cercaNelMenu("salute", tutti)[0].url).toBe("/admin/salute");
    expect(cercaNelMenu("cron", tutti).map((v) => v.url)).toContain("/admin/salute?tab=job");
    expect(cercaNelMenu("sicurezza", tutti)[0]).toMatchObject({ url: "/admin/impostazioni/sicurezza", dove: "Impostazioni" });
    expect(cercaNelMenu("opportunita", tutti)[0].url).toBe("/admin/marketing/opportunita");
    expect(cercaNelMenu("   ", tutti)).toEqual([]);
  });

  it("chi cerca il nome di prima trova la pagina col nome nuovo", () => {
    const prima = { "elenco clienti": "/admin/aziende", outreach: "/admin/marketing", "sales os": "/admin/marketing/dashboard?sezione=previsioni", connessioni: "/admin/salute?tab=connessioni", "dashboard crm": "/admin/marketing/dashboard", sincronizzazioni: "/admin/salute?tab=sync", "coorti di ricavo": "/admin/cohort", "lead scraper": "/admin/marketing/lead-scraper", "form builder": "/admin/marketing/form-builder", "email marketing": "/admin/marketing/email", "prodotti & servizi": "/admin/impostazioni/prodotti-servizi" };
    for (const [nome, url] of Object.entries(prima)) expect(cercaNelMenu(nome, tutti).map((v) => v.url), nome).toContain(url);
  });

  it("ogni scheda sta sotto una voce del menu, e dalla sua pagina si vede la barra con tutte le altre", () => {
    const voci = vociDelMenu(TUTTE_LE_VOCI, tutti);
    expect(TUTTE_LE_VOCI.filter((v) => madreDi(v).sotto || (v.sotto && madreDi(v) === v))).toEqual([]);
    for (const voce of voci) for (const p of voce.pagine) {
      const [via, query = ""] = p.url.split("?");
      expect(paginaDi(via, query)?.url, p.url).toBe(p.url);
      const schede = schedeDellaVoce(via, query, tutti);
      if (voce.pagine.length < 2) expect(schede, p.url).toBeNull();
      else expect(schede?.pagine.map((x) => x.url), p.url).toEqual(voce.pagine.map((x) => x.url));
    }
    for (const voce of vociImpostazioni(ADMIN_SETTINGS_NAV.flatMap((g) => g.items), () => true)) for (const p of voce.pagine) {
      expect(eImpostazione(p.url), p.url).toBe(true);
      expect(schedeDellaVoce(p.url, "", tutti)?.pagine.length ?? 1, p.url).toBe(voce.pagine.length);
    }
  });

  it("nei dettagli si accende la voce giusta e la barra non c'è", () => {
    const attese = { "/admin/aziende/1": "Aziende", "/admin/companies/1/pacchetto-custom": "Aziende", "/admin/piani/1": "Piani e prezzi", "/admin/marketing/contatti/1": "Contatti", "/admin/marketing/preventivi/1/modifica": "Preventivi", "/admin/marketing/whatsapp/broadcast/nuovo": "Campagne", "/admin/campagne/1/analytics": "Campagne", "/admin/marketing/whatsapp-locale/numeri": "WhatsApp dal telefono", "/admin/email/ai": "Posta" };
    for (const [via, voce] of Object.entries(attese)) {
      expect(madreDi(paginaDi(via)!).title, via).toBe(voce);
      expect(schedeDellaVoce(via, "", tutti), via).toBeNull();
    }
    expect(paginaDi("/admin/indirizzo-che-non-esiste")).toBeUndefined();
  });

  it("una voce porta alla prima pagina che chi guarda può aprire, e sparisce se non ce ne sono", () => {
    const voci = vociDelMenu(TUTTE_LE_VOCI, solo("can_view_platform_stats"));
    expect(voci.find((v) => v.title === "Fatturato")?.url).toBe("/admin/cohort");
    expect(voci.map((v) => v.title)).not.toContain("Librerie comuni");
    expect(schedeDellaVoce("/admin/sito", "", solo("can_view_platform_stats"))).toBeNull();
    expect(schedeDellaVoce("/admin/sito", "", solo("can_view_platform_stats", "can_manage_marketing"))?.pagine.map((p) => p.nome)).toEqual(["Traffico", "Moduli"]);
    expect(vociDelMenu(TUTTE_LE_VOCI, solo("crm_operatore")).map((v) => v.title)).toEqual(["Contatti", "Trattative", "Calendario"]);
  });

  it("non propone pagine che chi cerca non può aprire", () => {
    const suoi = solo("crm_operatore");
    expect(cercaNelMenu("a", suoi).every((v) => v.url.startsWith("/admin/marketing/") || v.dove === "Impostazioni")).toBe(true);
    expect(cercaNelMenu("piani", solo("can_manage_companies"))).toEqual([]);
    expect(cercaNelMenu("posta", solo("can_view_platform_stats")).map((v) => v.url)).not.toContain("/admin/email");
  });
});
