/**
 * Il totale dei lavori nella testata dell'editor (22/12/2026): sembrava un bottone e non rispondeva.
 * Ora si apre, dice da cosa è fatto e porta dove si corregge.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TotaleLavori } from "@/components/planimetrie/editor/TotaleLavori";
import { dettaglioCosto } from "@/lib/planimetrie/costoProposta";
import { conPrezziProposti, FONTI_VUOTE } from "@/lib/planimetrie/prezziProposti";
import { importiLavorazioni, studioVariante, vociNelTotale } from "@/lib/planimetrie/studioImmobiliare";
import { piantaCollaudo, piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";

const f = vi.hoisted(() => ({ vede: true }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewPreventivi: f.vede }) }));
vi.mock("@/lib/planimetrie/fontiPrezzi", () => ({ useFontiPrezzi: () => ({ fonti: { listino: [] as unknown[], prezzario: {}, prezzarioNome: null as string | null } }) }));

/** Gli spazi dei formati numerici non sono quelli della tastiera. */
const piano = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const euro = (n: number) => piano(new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n));
/** Una parete portante ancora da riscontrare: la demolizione resta in elenco, fuori dal totale. */
function conParteSospesa() {
  const d = piantaCollaudoConVariante(), p = d.livelli[0].proposte[0];
  d.livelli[0].fatto.muri = d.livelli[0].fatto.muri.map(m => m.id === "t4" ? { ...m, funzioneDaVerificare: true } : m);
  p.muri = p.muri.map(m => m.id === "t4" ? { ...m, stato: "da_demolire", funzioneDaVerificare: true } : m);
  p.aree = [{ id: "prato1", tipo: "prato", contorno: [{ x: -600, y: 800 }, { x: -100, y: 800 }, { x: -100, y: 1200 }, { x: -600, y: 1200 }], stato: "nuovo" }];
  return d;
}
const righe = (d: ReturnType<typeof conParteSospesa>) => conPrezziProposti(studioVariante(d, "A").righe, FONTI_VUOTE);
function monta(p: Partial<Parameters<typeof TotaleLavori>[0]> = {}) {
  return render(<TotaleLavori documento={piantaCollaudo()} proposta={conParteSospesa()} ambito="progetto:A" companyId="ditta" {...p} />);
}
beforeEach(() => { f.vede = true; });

describe("dettaglio del totale", () => {
  it("la somma delle fasi è il totale, e una voce senza misura né prezzo conta una volta sola", () => {
    const tutte = righe(conParteSospesa());
    const senzaNiente = tutte.map((r, i) => i === 0 ? { ...r, quantita: null, prezzo: undefined } : r);
    for (const elenco of [tutte, senzaNiente]) {
      const d = dettaglioCosto(elenco);
      expect(d.totale).toBe(importiLavorazioni(vociNelTotale(elenco)).importo);
      expect(d.fasi.reduce((s, x) => s + (x.importo ?? 0), 0)).toBeCloseTo(d.totale!, 2);
      expect(d.fasi.reduce((s, x) => s + x.lavorazioni, 0)).toBe(d.lavorazioni);
      expect(d.fasi.reduce((s, x) => s + x.daCompletare, 0)).toBe(d.mancanti.length);
    }
    expect(dettaglioCosto(senzaNiente).mancanti.length).toBeLessThanOrEqual(dettaglioCosto(tutte).mancanti.length + 1);
  });
});

describe("il totale nella testata", () => {
  it("è un bottone: si apre, elenca le fasi, nomina cosa manca e porta ai lavori e ai costi", () => {
    const onLavori = vi.fn(), continua = vi.fn();
    monta({ onLavori, costi: { continua } });
    const d = dettaglioCosto(righe(conParteSospesa()));
    const bottone = screen.getByRole("button", { name: /^Lavori/ });
    expect(piano(bottone.textContent)).toContain(euro(d.totale!));
    expect(piano(bottone.textContent)).toContain(`${d.mancanti.length} da completare`);
    expect(bottone).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(bottone);
    const riquadro = screen.getByRole("dialog", { name: "Totale dei lavori" });
    const fasi = within(within(riquadro).getByRole("list", { name: "Lavori per fase" })).getAllByRole("listitem");
    expect(fasi).toHaveLength(d.fasi.length);
    d.fasi.forEach((x, i) => {
      expect(fasi[i]).toHaveTextContent(x.nome);
      if (x.importo !== null) expect(piano(fasi[i].textContent)).toContain(euro(x.importo));
    });
    // Quello che manca si chiama per nome.
    expect(d.mancanti.some(r => r.id === "t4")).toBe(true);
    expect(riquadro).toHaveTextContent(d.mancanti.find(r => r.id === "t4")!.descrizione);
    expect(riquadro).toHaveTextContent("IVA esclusa");
    fireEvent.click(within(riquadro).getByRole("button", { name: "Lavori per ambiente" }));
    expect(onLavori).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(bottone);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Salva e verifica i costi" }));
    expect(continua).toHaveBeenCalledExactlyOnceWith("studio");
  });

  it("se non si può ancora salvare lo dice, e chi può solo guardare non trova comandi", () => {
    const continua = vi.fn();
    const { unmount } = monta({ costi: { continua, blocco: "Salvataggio in corso…" } });
    fireEvent.click(screen.getByRole("button", { name: /^Lavori/ }));
    const salva = screen.getByRole("button", { name: "Salva e verifica i costi" });
    expect(salva).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Salvataggio in corso…");
    unmount();
    monta();
    fireEvent.click(screen.getByRole("button", { name: /^Lavori/ }));
    expect(within(screen.getByRole("dialog")).queryAllByRole("button")).toEqual([]);
  });

  it("senza permesso sui preventivi, o guardando lo stato di fatto, non compare", () => {
    f.vede = false;
    const { container, unmount } = monta();
    expect(container).toBeEmptyDOMElement();
    unmount();
    f.vede = true;
    expect(monta({ ambito: "fatto" }).container).toBeEmptyDOMElement();
  });
});
