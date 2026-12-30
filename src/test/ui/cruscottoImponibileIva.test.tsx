// D08: acquisito e fatturato mostrano imponibile, IVA e totale; quello che non si sa è «—».
import { cleanup, render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { altriNumeri } from "@/components/cruscotto/economico/altriNumeri";
import { righeVenduto, scomponiVenduto, type CommessaVenduta } from "@/lib/cruscotto/vendutoCommesse";
import { numeriInCima } from "@/pages/azienda/ComeStiamoAndando";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
afterEach(cleanup);

const t = (s: string, v: Record<string, unknown> = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));
const commessa = (id: string, extra: Partial<CommessaVenduta>) => ({
  id, created_at: "2026-12-10T10:00:00Z", total_amount: 1000, vat_rate: 22, vat_breakdown: null,
  workflow_kind: null, commessa_generale_id: null, variazioni: [], ...extra,
}) as CommessaVenduta;
const testo = (nodo: React.ReactNode) => render(<MemoryRouter>{nodo}</MemoryRouter>).container.textContent!.replace(/\s/g, " ");

describe("Cruscotto: imponibile, IVA e totale", () => {
  it("acquisito: il numero in cima resta IVA inclusa, con la scomposizione (varianti comprese)", () => {
    const righe = righeVenduto([commessa("a", {}), commessa("b", { variazioni: [{ status: "approvato", impatto_economico: 100 }] as never })]);
    expect(scomponiVenduto(righe)).toEqual({ totale: 2562, imponibile: 2100, iva: 462, senzaImponibile: 0 });
    const out = testo(numeriInCima({
      t: t as never, periodo: "Questo mese", conAcquisito: true, conMargini: false, onAcquisito: () => {},
      scaduto: { totale: 0, quanti: 0, caricando: false, fontiMancanti: [] },
      margini: { dati: null, caricando: false, errore: false },
      dati: { finance: { revenueThisMonth: 2562, revenuePrevMonth: 0, revenueCount: 2 } as never, financeError: null, vendutoError: null, companyTargets: null, isLoading: false, acquisitoPeriodo: righe },
    }).acquisito);
    expect(out).toMatch(/Imponibile 2\.?100.*IVA 462.*Totale 2\.?562/);
  });

  it("a misura l'imponibile non è noto: «—», non una somma parziale né zero", () => {
    const righe = righeVenduto([commessa("a", {}), commessa("m", {
      order_type: "appaltatore_lavoro", valorizzazione: "a_misura", crediti_misura: { fatturato: 500, incassato: 0, residuo: 500, scaduto: 0, documenti: [] },
    })]);
    expect(scomponiVenduto(righe)).toEqual({ totale: 1720, imponibile: null, iva: null, senzaImponibile: 1 });
  });

  it("fatturato del mese: resta IVA esclusa, con IVA e totale", () => {
    const out = testo(altriNumeri({ t: t as never, colonne: false, attesa: false, nonLette: false, fatture: { importo: 1000, iva: 220, totale: 1220, quante: 1, attesa: false, errore: false } }).fatturato);
    expect(out).toContain("IVA esclusa");
    expect(out).toMatch(/Imponibile 1\.?000.*IVA 220.*Totale 1\.?220/);
  });
});
