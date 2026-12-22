/** Il testo del contratto avanti e indietro dal foglio dell'editor (documento di TipTap). */
import type { JSONContent } from "@tiptap/react";
import { blocchiContratto, CAMPO_CONTRATTO, rigaDaTratti, type Tratto } from "./testoContratto";

const marchi = (x: Tratto) => [x.b && "bold", x.i && "italic", x.u && "underline"].filter((s): s is string => !!s).map(type => ({ type }));
function nodi(tratti: Tratto[]): JSONContent[] {
  return tratti.flatMap(x => {
    const marks = marchi(x), r: JSONContent[] = [];
    let da = 0;
    const testo = (t: string) => { if (t) r.push({ type: "text", text: t, ...(marks.length ? { marks } : {}) }); };
    for (const m of x.t.matchAll(CAMPO_CONTRATTO)) {
      testo(x.t.slice(da, m.index)); da = m.index! + m[0].length;
      r.push({ type: "campo", attrs: { chiave: m[1] }, ...(marks.length ? { marks } : {}) });
    }
    testo(x.t.slice(da));
    return r;
  });
}
const paragrafo = (tratti: Tratto[]): JSONContent => ({ type: "paragraph", content: nodi(tratti) });

export function docDaContratto(testo: string): JSONContent {
  const blocchi = blocchiContratto(testo), content: JSONContent[] = [];
  let atteso = 0;
  blocchi.forEach((b, n) => {
    const ultimo = content[content.length - 1];
    if (b.tipo === "vuota") {
      // Lo stacco prima e dopo i titoli lo dà già il titolo.
      const dopo = blocchi.slice(n + 1).find(x => x.tipo !== "vuota");
      if (ultimo && ultimo.type !== "heading" && dopo && dopo.tipo !== "titolo") content.push({ type: "paragraph" });
    } else if (b.tipo === "titolo") content.push({ type: "heading", attrs: { level: b.livello }, content: nodi([{ t: b.testo }]) });
    else if (b.tipo === "testo") content.push(paragrafo(b.tratti));
    else {
      const voce: JSONContent = { type: "listItem", content: [paragrafo(b.tratti)] };
      if (b.tipo === "punto") { if (ultimo?.type === "bulletList") ultimo.content!.push(voce); else content.push({ type: "bulletList", content: [voce] }); }
      else if (ultimo?.type === "orderedList" && b.numero === atteso) ultimo.content!.push(voce);
      else content.push({ type: "orderedList", attrs: { start: b.numero }, content: [voce] });
      if (b.tipo === "numero") atteso = b.numero + 1;
    }
  });
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/** Le righe di un paragrafo: «a capo» dentro il paragrafo ne fa due. */
function righe(n: JSONContent, soloTesto = false): string[] {
  const gruppi: Tratto[][] = [[]];
  for (const c of n.content ?? []) {
    if (c.type === "hardBreak") { gruppi.push([]); continue; }
    const ha = (t: string) => !soloTesto && !!c.marks?.some(m => m.type === t);
    gruppi[gruppi.length - 1].push({ t: c.type === "campo" ? `{{${c.attrs?.chiave}}}` : c.text ?? "", b: ha("bold"), i: ha("italic"), u: ha("underline") });
  }
  return gruppi.map(g => rigaDaTratti(g).trim());
}

export function contrattoDaDoc(doc: JSONContent): string {
  const r: string[] = [];
  const elenco = (n: JSONContent) => {
    let k = Number(n.attrs?.start ?? 1);
    for (const voce of n.content ?? []) {
      const testi = (voce.content ?? []).filter(c => c.type === "paragraph" || c.type === "heading").flatMap(c => righe(c)).filter(Boolean);
      if (testi.length) r.push(`${n.type === "orderedList" ? `${k++}.` : "-"} ${testi.join(" ")}`);
      (voce.content ?? []).filter(c => /List$/.test(c.type ?? "")).forEach(elenco);
    }
  };
  for (const n of doc.content ?? []) {
    if (/List$/.test(n.type ?? "")) elenco(n);
    else if (n.type === "heading") {
      const testo = righe(n, true).filter(Boolean).join(" ");
      if (!testo) continue;
      if (r.length && r[r.length - 1]) r.push("");
      r.push(`${"#".repeat(n.attrs?.level ?? 2)} ${testo}`);
    } else r.push(...righe(n));
  }
  return r.join("\n").trim();
}
/** Lo stesso testo scritto in modo uniforme, per capire se due contratti sono davvero diversi. */
export const contrattoUniforme = (testo: string) => contrattoDaDoc(docDaContratto(testo));
