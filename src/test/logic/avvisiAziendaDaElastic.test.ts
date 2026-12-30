import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type AttivitaAssegnata,
  emailPiuAttivita,
  MASSIMO_ELENCATE,
  nataScaduta,
  raggruppaPerPersona,
} from "../../../supabase/functions/system-emails-tick/attivitaAssegnate";

const leggi = (f: string) => readFileSync(join(__dirname, "../../../supabase/functions", f), "utf8");
const attivita = (id: number, p: Partial<AttivitaAssegnata> = {}): AttivitaAssegnata => ({
  id: `t${id}`, title: `Chiama ${id}`, due_date: "2026-12-28", company_id: "az1",
  created_by: "capo", assigned_to: "luca", created_at: "2026-12-22T16:18:52Z", ...p,
});

describe("attività assegnate: una email per persona, non una per attività", () => {
  it("cento attività importate insieme fanno un gruppo per persona e azienda", () => {
    const cento = Array.from({ length: 100 }, (_, i) => attivita(i));
    const gruppi = raggruppaPerPersona([...cento, attivita(200, { assigned_to: "sara" }), attivita(201, { company_id: "az2" })]);
    expect(gruppi.map((g) => [g.companyId, g.assegnatario, g.attivita.length])).toEqual([
      ["az1", "luca", 100], ["az1", "sara", 1], ["az2", "luca", 1],
    ]);
  });

  it("niente email a chi assegna a sé stesso né per le attività nate già scadute", () => {
    expect(raggruppaPerPersona([
      attivita(1, { created_by: "luca" }),
      attivita(2, { assigned_to: null }),
      attivita(3, { due_date: "2024-11-04" }),
    ])).toEqual([]);
  });

  it("scaduta dopo la creazione, in scadenza oggi o senza data: si annuncia", () => {
    expect(nataScaduta({ due_date: "2026-12-10", created_at: "2026-12-01T08:00:00Z" })).toBe(false);
    expect(nataScaduta({ due_date: "2026-12-22", created_at: "2026-12-22T16:18:52Z" })).toBe(false);
    expect(nataScaduta({ due_date: null, created_at: "2026-12-22T16:18:52Z" })).toBe(false);
  });

  it("l'elenco parte dalla scadenza più vicina, si ferma al tetto e dice quante restano", () => {
    const [gruppo] = raggruppaPerPersona([
      attivita(1, { title: "Ultima", due_date: null }),
      ...Array.from({ length: 24 }, (_, i) => attivita(i + 10)),
      attivita(2, { title: "Prima <b>", due_date: "2026-12-23" }),
    ]);
    const { subject, html } = emailPiuAttivita({ nome: "Luca", mittente: "Anna Verdi", attivita: gruppo.attivita, url: "https://x/azienda/attivita" });
    expect(subject).toBe("26 nuove attività da Anna Verdi");
    expect(html.match(/<li>/g)).toHaveLength(MASSIMO_ELENCATE);
    expect(html).toContain("<ul><li>Prima &lt;b&gt; · entro 23/12/2026</li>");
    expect(html).not.toContain("Ultima");
    expect(html).toContain("E altre 6 nell'elenco completo.");
  });
});

describe("gli avvisi dell'azienda ai suoi escono da Elastic, non da Resend", () => {
  for (const [file, modello] of [
    ["system-emails-tick/index.ts", "task_assigned"],
    ["task-riepilogo-email/index.ts", "task_riepilogo"],
    ["generali-avvisi/index.ts", "commesse_generali_avvisi"],
    ["attese-operatore-sollecito/index.ts", "attese_operatore"],
  ]) {
    it(modello, () => {
      const chiamate = leggi(file).split("await sendEmailUnified({").slice(1)
        .map((c) => c.slice(0, c.indexOf("});")))
        .filter((c) => c.includes(`templateName: "${modello}"`));
      expect(chiamate).toHaveLength(1);
      expect(chiamate[0]).toContain("viaMarketingProvider: true");
    });
  }

  it("gli avvisi delle commesse generali partono anche con il credito email a zero", () => {
    const codice = leggi("generali-avvisi/index.ts");
    expect(codice).toContain("skipCredits: true,");
    expect(codice).not.toContain("skipCredits: false");
  });

  it("notifiche delle automazioni: il ripiego usa il mittente verificato su Elastic", () => {
    const codice = leggi("process-automation/index.ts");
    expect(codice).toContain('resolveSender(null, "marketing", supabase, { senzaSuffisso: true })');
    expect(codice).toContain("from: conNomeAzienda(mittenteCondiviso),");
    expect(codice).not.toContain("conNomeAzienda(provider.fromDefault)");
  });
});
