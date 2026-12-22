import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TelaPlanimetria, type Selezione } from "@/components/planimetrie/editor/TelaPlanimetria";
import { aPlanimetria, datiVista, piantaVuota, type Pianta, type Punto } from "@/components/planimetrie/editor/adattatore";
import { aggiungiElemento, aggiungiStanza, rettangolo } from "@/components/planimetrie/editor/comandi";

/** Nomi e misure scritti sul disegno non si coprono: si guardano i riquadri veri, coi loro spostamenti e giri. */
afterEach(cleanup);

type Riquadro = { minX: number; maxX: number; minY: number; maxY: number };

function nelDisegno(el: Element, angoli: Punto[]): Riquadro {
  const passi: string[] = [];
  for (let e: Element | null = el; e && e.tagName !== "svg"; e = e.parentElement) passi.unshift(e.getAttribute("transform") ?? "");
  // Il primo passo è lo spostamento di tutta la pianta sullo schermo: uguale per tutti, non cambia i confronti.
  const mosse: string[] = passi.join(" ").match(/(translate|rotate|scale)\([^)]*\)/g) ?? [];
  const punti = angoli.map(p => mosse.reduceRight<Punto>((q, mossa) => {
    const [a, b = 0] = mossa.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
    if (mossa.startsWith("translate")) return { x: q.x + a, y: q.y + b };
    if (mossa.startsWith("scale")) return { x: q.x * a, y: q.y * (mossa.includes(",") || mossa.trim().includes(" ") ? b : a) };
    const r = a * Math.PI / 180;
    return { x: q.x * Math.cos(r) - q.y * Math.sin(r), y: q.x * Math.sin(r) + q.y * Math.cos(r) };
  }, p));
  const xs = punti.map(p => p.x), ys = punti.map(p => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
/** Una scritta centrata, stretta quanto basta: se si toccano queste si toccano di sicuro anche quelle vere. */
function scritta(t: Element): Riquadro {
  const corpo = Number(t.getAttribute("font-size")), mezza = (t.textContent ?? "").length * corpo * 0.5 / 2;
  const x = Number(t.getAttribute("x") ?? 0), y = Number(t.getAttribute("y") ?? 0);
  const [su, giu] = t.getAttribute("dominant-baseline") === "central" ? [corpo * 0.4, corpo * 0.4] : [corpo * 0.7, 0];
  return nelDisegno(t, [{ x: x - mezza, y: y - su }, { x: x + mezza, y: y - su }, { x: x + mezza, y: y + giu }, { x: x - mezza, y: y + giu }]);
}
function cartellino(g: Element): Riquadro {
  const r = g.querySelector("rect")!, [x, y, w, h] = ["x", "y", "width", "height"].map(k => Number(r.getAttribute(k) ?? 0));
  return nelDisegno(r, [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]);
}
const siToccano = (a: Riquadro, b: Riquadro) => a.maxX > b.minX + 0.01 && a.minX < b.maxX - 0.01 && a.maxY > b.minY + 0.01 && a.minY < b.maxY - 0.01;

function disegna(pianta: Pianta, selezione: Selezione | null, misureSoloSelezione = false) {
  const documento = aPlanimetria(pianta);
  const tutti = new Map(pianta.locali.map(l => [l.id, "tutti" as const]));
  const { container } = render(<TelaPlanimetria pianta={pianta} dati={datiVista(pianta, documento, "fatto")} latiModificabili={tutti} vista="fatto"
    selezione={selezione} misureSoloSelezione={misureSoloSelezione} camera={{ s: 0.8, tx: 80, ty: 80 }} larghezza={800} altezza={560} sovrapposizioni={{}} />);
  const nomi = (id: string) => [...container.querySelectorAll(`text[data-tipo="locale"][data-id="${id}"]`)];
  const misure = (id: string) => [...container.querySelectorAll(`g[data-tipo="lato"][data-id="${id}"]`)];
  return { container, nomi, misure };
}

describe("scritte sulla pianta", () => {
  it.each([80, 95, 110, 130, 160, 200, 260].flatMap(l => [80, 110, 150, 240].map(p => [l, p] as const)))(
    "stanza scelta di %i × %i: ci sono le due misure e il nome non ci sta sotto", (larga, lunga) => {
      const { pianta, id } = aggiungiStanza(piantaVuota(), rettangolo({ x: 0, y: 0 }, { x: larga + 10, y: lunga + 10 }), { nome: "Ripostiglio" });
      const { nomi, misure } = disegna(pianta, { tipo: "locale", id });
      const testi = misure(id).map(m => m.textContent);
      // Interno: i muri nuovi sono da 10, metà per parte.
      for (const cm of [larga, lunga]) expect(testi).toContain((cm / 100).toFixed(2).replace(".", ","));
      for (const nome of nomi(id)) for (const m of misure(id)) expect(siToccano(scritta(nome), cartellino(m)), `${nome.textContent} su ${m.textContent}`).toBe(false);
    });

  it("la misura della parete scelta non copre nomi e misure delle stanze ai suoi lati", () => {
    // Due stanze basse sopra e una sotto: a metà della parete c'è già scritto da tutte e due le parti.
    const a = aggiungiStanza(piantaVuota(), rettangolo({ x: 0, y: 0 }, { x: 200, y: 90 }), { nome: "Bagno" });
    const b = aggiungiStanza(a.pianta, rettangolo({ x: 200, y: 0 }, { x: 420, y: 90 }), { nome: "Cameretta" });
    const c = aggiungiStanza(b.pianta, rettangolo({ x: 0, y: 90 }, { x: 420, y: 300 }), { nome: "Camera matrimoniale" });
    const lunga = { ...c.pianta.muri[0], id: "lunga", p1: { x: 0, y: 90 }, p2: { x: 420, y: 90 } };
    const pianta = { ...c.pianta, muri: [...c.pianta.muri.filter(m => m.p1.y !== 90 || m.p2.y !== 90), lunga] };
    const { container, nomi, misure } = disegna(pianta, { tipo: "muro", id: "lunga" });
    const sua = container.querySelector('g[data-tipo="quota-muro"][data-id="lunga"]')!;
    expect(sua).toHaveTextContent("4,20");
    for (const id of [a.id, b.id, c.id]) {
      for (const nome of nomi(id)) expect(siToccano(scritta(nome), cartellino(sua)), nome.textContent!).toBe(false);
      for (const m of misure(id)) expect(siToccano(cartellino(m), cartellino(sua)), m.textContent!).toBe(false);
    }
  });

  it("se non ci sta tutto restano le misure: il nome è già nel pannello, e torna quando la stanza non è più scelta", () => {
    const { pianta, id } = aggiungiStanza(piantaVuota(), rettangolo({ x: 0, y: 0 }, { x: 90, y: 90 }), { nome: "Ripostiglio" });
    const scelta = disegna(pianta, { tipo: "locale", id });
    expect(scelta.misure(id).length).toBeGreaterThan(0);
    expect(scelta.nomi(id)).toHaveLength(0);
    cleanup();
    expect(disegna(pianta, null).nomi(id).length).toBeGreaterThan(0);
  });

  it.each([false, true])("le misure dell'oggetto scelto non coprono i nomi delle stanze (telefono: %s)", telefono => {
    const a = aggiungiStanza(piantaVuota(), rettangolo({ x: 0, y: 0 }, { x: 260, y: 220 }), { nome: "Camera" });
    const b = aggiungiStanza(a.pianta, rettangolo({ x: 260, y: 0 }, { x: 420, y: 220 }), { nome: "Lavanderia" });
    // Uno split sul muro in comune: la sua misura cade nella stanza accanto, proprio dove starebbe il nome.
    const c = aggiungiElemento(b.pianta, { tipo: "split_clima", larghezza: 90, profondita: 22, altezza: 30 }, { x: 266, y: 110 }, { rotazione: 90 });
    const { container, nomi } = disegna(c.pianta, { tipo: "elemento", id: c.id }, telefono);
    const quote = [...container.querySelectorAll(`[data-quote-ingombro="${c.id}"] text`)];
    expect(quote).toHaveLength(2);
    expect(nomi(b.id).length).toBeGreaterThan(0);
    for (const q of quote) for (const nome of [...nomi(a.id), ...nomi(b.id)]) expect(siToccano(scritta(nome), scritta(q)), `${nome.textContent} su ${q.textContent}`).toBe(false);
  });
});
