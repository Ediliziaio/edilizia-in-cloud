import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  descriviRicercaRegistro, interpretaRicercaRegistro, pivaDa, pivaValida,
} from "../../../supabase/functions/_shared/leadScraperRegistro";
import { entratiNellaLista, esitoSalvataggioCrm, listaDaRicerca, pulisciLista } from "@/pages/admin/marketing/leadScraperLogica";

describe("Registro Imprese: come si legge la ricerca", () => {
  it("le P.IVA delle ricerche a vuoto del 17/06 e 30/09 sono P.IVA, non ATECO", () => {
    expect(interpretaRicercaRegistro("04192420166")).toEqual({ tipo: "piva", valore: "04192420166" });
    expect(interpretaRicercaRegistro("IT01881340937")).toEqual({ tipo: "piva", valore: "01881340937" });
    expect(interpretaRicercaRegistro(" it 018 813 409 37 ")).toEqual({ tipo: "piva", valore: "01881340937" });
  });
  it("un nome che comincia con un numero resta un nome", () => {
    expect(interpretaRicercaRegistro("46 GOLD SOCIETA' A RESPONSABILITA' LIMITATA").tipo).toBe("nome");
  });
  it("i codici ATECO, con o senza punti", () => {
    expect(interpretaRicercaRegistro("41")).toEqual({ tipo: "ateco", valore: "41" });
    expect(interpretaRicercaRegistro("4332")).toEqual({ tipo: "ateco", valore: "4332" });
    expect(interpretaRicercaRegistro("43.32.02")).toEqual({ tipo: "ateco", valore: "433202" });
  });
  it("vuoto e nomi", () => {
    expect(interpretaRicercaRegistro("  ").tipo).toBe("vuota");
    expect(interpretaRicercaRegistro("ENNEAPI GENERAL CONTRACTOR S.R.L.").tipo).toBe("nome");
  });
  it("la cifra di controllo della P.IVA", () => {
    expect(pivaValida("12345678903")).toBe(true);
    expect(pivaValida("12345678901")).toBe(false);
    expect(pivaDa("1234567890")).toBeNull();
    expect(descriviRicercaRegistro({ tipo: "piva", valore: "12345678901" })).toContain("non torna");
  });
});

describe("dal Lead Scraper all'Outreach: la lista", () => {
  it("nome della lista dalla ricerca", () => {
    expect(listaDaRicerca("Registro Imprese · ATECO 41 · MI")).toBe("scraper-registro-imprese-ateco-41-mi");
    expect(listaDaRicerca("impresa edile · Città di Forlì · OSM")).toBe("scraper-impresa-edile-citta-di-forli-osm");
    expect(listaDaRicerca(null)).toBe("scraper-lead");
  });
  it("il nome scritto a mano diventa un tag pulito", () => {
    expect(pulisciLista("  Edili Milano Dicembre ")).toBe("edili-milano-dicembre");
    expect(pulisciLista("   ")).toBeNull();
  });
  it("ogni lead non salvato ha un motivo, errori compresi", () => {
    expect(esitoSalvataggioCrm({ pushed: 3, duplicates: 2, failed: 1 })).toBe("2 già nel CRM · 1 non salvati per errore");
  });
});

describe("pagina: niente invii a freddo fuori dall'Outreach", () => {
  const pagina = readFileSync("src/pages/admin/marketing/AdminLeadScraper.tsx", "utf8");
  it("non chiama più send_outreach, enroll_sequence né generate_sequence", () => {
    for (const azione of ["send_outreach", "enroll_sequence", "generate_sequence"]) {
      expect(pagina).not.toContain(`"${azione}"`);
    }
  });
  it("la rotta e la voce di menu sono solo super admin, come la funzione", () => {
    expect(readFileSync("src/routes/adminRoutes.tsx", "utf8")).toMatch(/marketing\/lead-scraper" element=\{<RequireAdminPermission permission="super_admin">/);
  });
});

describe("pagina: azioni AI e lotti", () => {
  const pagina = readFileSync("src/pages/admin/marketing/AdminLeadScraper.tsx", "utf8");
  it("il messaggio AI va a lotti da 40, come legge la funzione", () => {
    expect(pagina).toContain('batchInvoke("Messaggio AI", "generate_outreach", resultIds, 40)');
  });
  it("pipeline e qualifica senza selezione lavorano sui lead visibili, non su tutti", () => {
    expect(pagina).toMatch(/const lanciaAI = [\s\S]*?visibleResults\.map/);
    expect(pagina).not.toMatch(/results\.map\(\(r\) => r\.id\);\s*return batchInvoke\("Qualifica AI"/);
  });
  it("il polling del job massivo non riprova all'infinito", () => {
    expect(pagina).toMatch(/\+\+erroriPoll >= 10/);
  });
});

describe("pagina: errori e dati scritti a mano", () => {
  const pagina = readFileSync("src/pages/admin/marketing/AdminLeadScraper.tsx", "utf8");
  it("le schede mostrano il motivo vero dell'errore, non «non-2xx»", () => {
    expect(pagina).not.toContain("if (error) throw new Error(error.message);");
    expect((pagina.match(/messaggioErroreFunzione\(error\)/g) || []).length).toBeGreaterThanOrEqual(3);
  });
  it("un'email cambiata a mano perde lo stato della vecchia", () => {
    expect(pagina).toMatch(/cambiata \? \{ email_status:/);
  });
});

describe("salva nel CRM: chi c'è già entra comunque nella lista", () => {
  it("i duplicati collegati contano nella lista", () => {
    const d = { pushed: 1, duplicates: 4, suppressed: 1, in_lista: 5, opp_senza_pipeline: 1 };
    expect(entratiNellaLista(d)).toBe(5);
    expect(esitoSalvataggioCrm(d)).toBe("4 già nel CRM, collegati · 1 in opt-out, esclusi · 1 senza opportunità: nessuna pipeline");
  });
  it("con la funzione vecchia (senza in_lista) conta i nuovi", () => {
    expect(entratiNellaLista({ pushed: 3, duplicates: 2 })).toBe(3);
  });
  it("la funzione collega il duplicato e gli aggiunge la lista, opt-out prima di tutto", () => {
    const fn = readFileSync("supabase/functions/lead-scraper/index.ts", "utf8");
    const blocco = fn.slice(fn.indexOf('if (action === "push_crm")'), fn.indexOf('if (action === "deep_enrich")'));
    expect(blocco).toMatch(/if \(dup\) \{[\s\S]*?nellaLista\(dup\.id[\s\S]*?crm_contact_id: dup\.id/);
    expect(blocco.indexOf("suppressedMap.has")).toBeLessThan(blocco.indexOf("if (l.pushed_to_crm)"));
    expect(blocco).toContain('.is("deleted_at", null)');
  });
});

describe("esito: lo stato vero nell'Outreach", () => {
  it("vince lo stato che dice di più", async () => {
    const { statoOutreachContatto } = await import("@/pages/admin/marketing/leadScraperLogica");
    expect(statoOutreachContatto(["completed", "replied"])?.testo).toBe("ha risposto");
    expect(statoOutreachContatto(["paused", "active"])?.testo).toBe("in sequenza");
    expect(statoOutreachContatto([])).toBeNull();
  });
});

describe("pagina: ricerca aperta e ICP restano", () => {
  const pagina = readFileSync("src/pages/admin/marketing/AdminLeadScraper.tsx", "utf8");
  it("la ricerca aperta sta nell'indirizzo, non in uno stato che si perde", () => {
    expect(pagina).toContain('parametri.get("ricerca")');
    expect(pagina).not.toContain("useState<string | null>(null);\n\n  const [selected");
  });
  it("l'ICP scritto a mano si ricorda", () => {
    expect(pagina).toMatch(/localStorage\.getItem\(CHIAVE_ICP\)/);
  });
});

describe("arruola in sequenza dal Lead Scraper", () => {
  const pagina = readFileSync("src/pages/admin/marketing/AdminLeadScraper.tsx", "utf8");
  it("usa il dialogo dell'Outreach sulla lista dei lead salvati, non un invio suo", () => {
    expect(pagina).toMatch(/<OutreachEnrollListDialog[\s\S]*?lista=\{\{ nome: listaUsata, tag: listaUsata \}\}/);
    expect(pagina).not.toContain("outreach-enroll");
  });
  it("conta i contatti della lista per tag, fuori dal cestino", () => {
    expect(pagina).toMatch(/\.is\("deleted_at", null\)\.contains\("tags", \[listaUsata\]\)/);
  });
});

describe("email ipotizzate: fuori dal CRM e dall'Outreach", () => {
  it("affidabili solo trovate, verificate e PEC", async () => {
    const { emailAffidabile } = await import("../../../supabase/functions/_shared/leadScraperEmail");
    expect(["found", "verified", "pec"].every(emailAffidabile)).toBe(true);
    expect(["guessed", "verified_mx", "none", null, undefined].some(emailAffidabile)).toBe(false);
  });
  it("salva nel CRM e aggiorna CRM usano la stessa regola", () => {
    const fn = readFileSync("supabase/functions/lead-scraper/index.ts", "utf8");
    expect(fn).toContain("email: emailBuona,");
    expect(fn).not.toContain("TRUSTED_EMAIL");
    expect((fn.match(/emailAffidabile\(l\.email_status\)/g) || []).length).toBe(2);
  });
  it("l'esito dice quante email ipotizzate sono rimaste nelle note", () => {
    expect(esitoSalvataggioCrm({ pushed: 2, email_da_verificare: 1 })).toContain("1 con email ipotizzata");
  });
});

describe("chi è arruolabile", () => {
  it("email trovata o verificata, non PEC, non già cliente", async () => {
    const { leadArruolabile, leadHot } = await import("@/pages/admin/marketing/leadScraperLogica");
    expect(leadArruolabile({ email: "a@b.it", email_status: "found" })).toBe(true);
    expect(leadArruolabile({ email: "a@pec.it", email_status: "pec" })).toBe(false);
    expect(leadArruolabile({ email: "a@b.it", email_status: "guessed" })).toBe(false);
    expect(leadArruolabile({ email: "a@b.it", email_status: "verified", is_existing_customer: true })).toBe(false);
    expect(leadHot({ ai_label: null, intent_score: 75 })).toBe(true);
  });
});
