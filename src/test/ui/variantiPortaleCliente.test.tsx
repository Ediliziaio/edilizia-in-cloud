/**
 * Le varianti nel portale del cliente: «Leggi e firma» compare quando serve (24/12/2026).
 *
 * Non era mai comparso: la pagina cercava `inviata`, `in_attesa_firma` e `da_firmare`, stati che il database non ammette, e
 * la variante da firmare (`in_attesa`) restava un'etichetta grezza senza pulsante. Qui gli stati si leggono dal vincolo
 * scritto nelle migrazioni, e sotto la pagina c'è un PostgREST in memoria che esegue i filtri: se torna uno stato che il
 * database non ammette, o se una variante da firmare perde il pulsante, la prova è rossa.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readdirSync, readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/helpers/postgrestFinto")).postgrestFinto.client }));
vi.mock("@/hooks/useFileRiservati", () => ({ useFileRiservati: () => [] as string[] }));

import { postgrestFinto as db, type RigaFinta } from "@/test/helpers/postgrestFinto";
import { VariantiDaApprovare } from "@/components/cliente/VariantiDaApprovare";
import { TimelineCantiere } from "@/components/orders/TimelineCantiere";
import { STATI_VARIANTE } from "@/lib/orders/statiVariante";

/** Gli stati che il database ammette: l'ultimo vincolo scritto nelle migrazioni. */
const AMMESSI = (() => {
  for (const file of readdirSync("supabase/migrations").filter(f => f.endsWith(".sql")).sort().reverse()) {
    const vincolo = readFileSync(`supabase/migrations/${file}`, "utf8").match(/ADD CONSTRAINT\s+ordini_variazione_status_check\s+CHECK\s*\(([^;]*)\)\s*;/i)?.[1];
    if (vincolo) return [...vincolo.matchAll(/'([^']+)'/g)].map(m => m[1]);
  }
  throw new Error("Nessuna migrazione dice quali stati ammette ordini_variazione");
})();

const FRA_UN_MESE = new Date(Date.now() + 30 * 86400000).toISOString(), IERI = new Date(Date.now() - 86400000).toISOString();
const variante = (n: number, status: string, x: RigaFinta = {}): RigaFinta => ({
  id: `v${n}`, order_id: "commessa", company_id: "azienda", numero_odv: n, titolo: `Lavoro ${n}`, descrizione: null, impatto_economico: 100 * n, impatto_giorni: 0, status,
  firma_token: status === "bozza" ? null : `link-${n}`, link_expires_at: status === "bozza" ? null : FRA_UN_MESE, link_revoked_at: null, created_at: "2026-12-01T09:00:00Z",
  firmato_il: status === "approvato" ? "2026-12-20T09:00:00Z" : null, offline_signed_on: null, richiesto_il: "2026-12-02", ...x,
});
const richiesta = (odv_id: string, token: string, x: RigaFinta = {}): RigaFinta => ({ id: token, odv_id, token, status: "pending", expires_at: FRA_UN_MESE, created_at: "2026-12-10T09:00:00Z", ...x });

let client: QueryClient;
function mostra(pagina: ReactNode) {
  render(<QueryClientProvider client={client}><MemoryRouter><Routes>
    <Route path="/" element={pagina} />
    {["/firma-odv/:token", "/firma-fea/:token"].map(path => <Route key={path} path={path} element={<Link to="/">Indietro</Link>} />)}
  </Routes></MemoryRouter></QueryClientProvider>);
}
const portale = () => mostra(<VariantiDaApprovare orderId="commessa" />);
const riga = async (n: number) => within((await screen.findByText(`Lavoro extra n. ${n} — Lavoro ${n}`)).closest<HTMLElement>(".rounded-lg")!);
const testo = () => document.body.textContent!.replace(/\u00a0/g, " ");
const dove = () => screen.queryAllByRole("link", { name: "Leggi e firma" }).map(l => l.getAttribute("href"));

beforeEach(() => {
  db.azzera();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); });

describe("gli stati", () => {
  it("l'app conosce quelli che il database ammette, e nessun altro", () => {
    expect([...STATI_VARIANTE].sort()).toEqual([...AMMESSI].sort());
  });

  /** Gli stati scritti a mano in un sorgente: nei filtri sulle varianti e, dove si parla solo di varianti, nei confronti e negli elenchi. */
  const scritti = (codice: string, confronti: boolean) => {
    const fra = (pezzo: string) => [...pezzo.matchAll(/["'`]([a-z_]{3,})["'`]/g)].map(m => m[1]);
    const filtri = codice.split(/from\(\s*["'`]ordini_variazione["'`]\s*\)/).slice(1).flatMap(dopo =>
      [...dopo.split(";")[0].matchAll(/\.(?:eq|neq|in|not|filter)\(\s*["'`]status["'`]\s*,([^)]*)/g)].flatMap(m => fra(m[1])));
    return confronti ? [...filtri, ...[...codice.matchAll(/\bstatus\s*[!=]==?\s*(["'`][^"'`]*["'`])/g), ...codice.matchAll(/StatoVariante\[\]\s*=\s*\[([^\]]*)\]/g)].flatMap(m => fra(m[1]))] : filtri;
  };

  it("la scheda e la cronologia che vede il cliente non ne nominano altri", () => {
    const scheda = scritti(readFileSync("src/components/cliente/VariantiDaApprovare.tsx", "utf8"), true);
    const cronologia = scritti(readFileSync("src/components/orders/TimelineCantiere.tsx", "utf8"), false);
    expect(scheda).toContain("in_attesa");
    expect(cronologia).toContain("bozza");
    expect([...scheda, ...cronologia].filter(stato => !AMMESSI.includes(stato))).toEqual([]);
  });

  it("il controllo riconosce gli errori di prima", () => {
    expect(scritti(`supabase.from("ordini_variazione").select("id").in("status", ["inviata", "da_firmare"]);`, false)).toEqual(["inviata", "da_firmare"]);
    expect(scritti(`supabase.from('ordini_variazione').select('id').not('status', 'in', '("proposta","in_attesa")');`, false)).toEqual(expect.arrayContaining(["proposta", "in_attesa"]));
    expect(scritti(`if (v.status === "in_attesa_firma") firma();\nconst DA_FIRMARE: StatoVariante[] = ["da_firmare"];`, true)).toEqual(["in_attesa_firma", "da_firmare"]);
  });
});

describe("la scheda del cliente", () => {
  it("con una variante per ogni stato: pulsante e avviso su quella da firmare, etichette leggibili sulle altre", async () => {
    db.tabelle = { ordini_variazione: AMMESSI.map((stato, i) => variante(i + 1, stato)) };
    portale();
    const n = (stato: string) => AMMESSI.indexOf(stato) + 1;
    expect((await riga(n("in_attesa"))).getByText("In attesa della tua firma")).toBeTruthy();
    expect((await riga(n("approvato"))).getByText("Approvato il 20 dic 2026")).toBeTruthy();
    expect((await riga(n("rifiutato"))).getByText("Rifiutato")).toBeTruthy();
    expect((await riga(n("annullato"))).getByText("Annullato dall'impresa")).toBeTruthy();
    // La bozza il database non la manda; se arrivasse, qui non si vede.
    expect(screen.queryByText(new RegExp(`Lavoro ${n("bozza")}$`))).toBeNull();

    expect(dove()).toEqual([`/firma-odv/link-${n("in_attesa")}`]);
    expect((await riga(n("in_attesa"))).getByRole("link", { name: "Leggi e firma" })).toBeTruthy();
    expect(screen.getByText("1 da approvare")).toBeTruthy();
    expect(screen.getByText("Finché non approvi, questi lavori non partono.")).toBeTruthy();
    // Nessuno stato scritto com'è nel database.
    for (const stato of AMMESSI) expect(testo()).not.toMatch(new RegExp(`(^|[^a-z_])${stato}([^a-z_]|$)`));
    // E la pagina chiede solo stati che esistono, mai le bozze.
    const chiesti = db.lette("ordini_variazione")[0].parametri.get("status")!.replace(/^in\.\(|\)$/g, "").split(",");
    expect(chiesti.sort()).toEqual(AMMESSI.filter(s => s !== "bozza").sort());
  });

  it("se non c'è niente da firmare, niente avviso; se non c'è nessuna variante, niente riquadro", async () => {
    db.tabelle = { ordini_variazione: [variante(1, "approvato", { firmato_il: null, offline_signed_on: "2026-12-18" }), variante(2, "rifiutato", { firmato_il: "2026-12-19T10:00:00Z" })] };
    portale();
    expect((await riga(1)).getByText("Approvato il 18 dic 2026")).toBeTruthy();
    expect((await riga(2)).getByText("Rifiutato il 19 dic 2026")).toBeTruthy();
    expect(testo()).not.toMatch(/da approvare|Finché non approvi/);
    expect(dove()).toEqual([]);
    cleanup(); client.clear();
    db.tabelle = { ordini_variazione: [variante(1, "in_attesa", { order_id: "di-un-altro" })] };
    portale();
    await waitFor(() => expect(testo()).toBe(""));
  });

  it("porta alla firma col codice se l'impresa l'ha chiesta, altrimenti al link di sempre", async () => {
    db.tabelle = {
      ordini_variazione: [1, 2, 3].map(n => variante(n, "in_attesa")),
      signature_requests: [richiesta("v1", "vecchia"), richiesta("v1", "nuova", { created_at: "2026-12-12T09:00:00Z" }), richiesta("v1", "gia-firmata", { status: "signed", created_at: "2026-12-14T09:00:00Z" }),
        richiesta("v2", "scaduta", { expires_at: IERI }), richiesta("altra-variante", "di-altri")],
    };
    portale();
    await riga(1);
    expect(dove()).toEqual(["/firma-odv/link-3", "/firma-odv/link-2", "/firma-fea/nuova"]);
    expect(screen.getByText("3 da approvare")).toBeTruthy();
  });

  it("se le richieste di firma non si leggono, il link di sempre resta", async () => {
    db.tabelle = { ordini_variazione: [variante(1, "in_attesa")], signature_requests: [richiesta("v1", "nuova")] };
    db.rotte = { signature_requests: { status: 403, code: "42501", message: "permission denied for table signature_requests" } };
    portale();
    await riga(1);
    expect(dove()).toEqual(["/firma-odv/link-1"]);
  });

  it("col link scaduto, revocato o mai nato dice che cosa fare, senza un pulsante che non funziona", async () => {
    db.tabelle = { ordini_variazione: [variante(1, "in_attesa", { link_expires_at: IERI }), variante(2, "in_attesa", { link_revoked_at: IERI }), variante(3, "in_attesa", { firma_token: null }),
      variante(4, "in_attesa", { link_expires_at: null, created_at: IERI }), variante(5, "in_attesa", { link_expires_at: null, created_at: "2020-01-01T00:00:00Z" })] };
    portale();
    for (const n of [1, 2, 5]) expect((await riga(n)).getByText("Il link per firmare non è più valido: chiedi all'impresa di rimandartelo.")).toBeTruthy();
    expect((await riga(3)).getByText("Il link per firmare non è ancora stato generato: chiedilo all'impresa.")).toBeTruthy();
    expect(dove()).toEqual(["/firma-odv/link-4"]);
  });

  it("un importo che non arriva è «—», mai 0,00 €", async () => {
    db.tabelle = { ordini_variazione: [variante(1, "in_attesa", { impatto_economico: null }), variante(2, "approvato", { impatto_economico: -150 })] };
    portale();
    await riga(1);
    expect(testo()).toContain("—");
    expect(testo()).toContain("-150,00 €");
    expect(testo()).not.toContain("0,00 €+");
    expect((await riga(1)).queryByText(/€/)).toBeNull();
  });

  it("se la lettura non riesce lo dice, e si può riprovare", async () => {
    db.tabelle = { ordini_variazione: [variante(1, "in_attesa")] };
    db.rotte = { ordini_variazione: { status: 500, code: "57014", message: "canceling statement due to statement timeout" } };
    portale();
    expect((await screen.findByRole("alert")).textContent).toContain("Lavori extra non disponibili.");
    db.rotte = {};
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await riga(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(dove()).toHaveLength(1);
  });

  it("tornando dalla firma la variante è già approvata", async () => {
    db.tabelle = { ordini_variazione: [variante(1, "in_attesa")] };
    portale();
    fireEvent.click(await screen.findByRole("link", { name: "Leggi e firma" }));
    db.tabelle = { ordini_variazione: [variante(1, "approvato")] };
    fireEvent.click(await screen.findByText("Indietro"));
    expect(await screen.findByText("Approvato il 20 dic 2026")).toBeTruthy();
    expect(testo()).not.toMatch(/da approvare|Leggi e firma/);
  });
});

describe("la cronologia della commessa", () => {
  const cronologia = async (ufficio: boolean) => {
    db.tabelle = { ordini_variazione: AMMESSI.map((stato, i) => variante(i + 1, stato, { titolo: `Variante ${stato}` })) };
    mostra(<TimelineCantiere orderId="commessa" companyId="azienda" adminView={ufficio} />);
    await screen.findByText("Variante approvato");
    return AMMESSI.filter(stato => screen.queryByText(`Variante ${stato}`)).sort();
  };
  it("al cliente racconta le varianti già decise, all'ufficio anche le bozze", async () => {
    expect(await cronologia(false)).toEqual(["annullato", "approvato", "rifiutato"]);
    cleanup(); client.clear();
    expect(await cronologia(true)).toEqual(["annullato", "approvato", "bozza", "rifiutato"]);
  });
});
