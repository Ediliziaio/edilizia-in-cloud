import type { Planimetria } from "../../../../shared/planimetrie/modello";
import type { ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import type { PiantaPer3D } from "@/lib/planimetrie/tred";
import { daPlanimetria } from "../editor/adattatore";
import { arredaStanza } from "../editor/arreda";

export type StileVideo = "originale" | "organico" | "contemporaneo";

/** Solo per la regia locale. La bozza, il computo e gli input AI mantengono gli elementi del documento. */
export function allestisciVideo(documento: Planimetria, scene: ScenaCasa[], stile: StileVideo, proposta?: string) {
  if (stile === "originale") return scene;
  const copie = new Map<PiantaPer3D, PiantaPer3D>();
  for (const s of scene) {
    if (copie.has(s.pianta) || !documento.livelli.some(l => l.id === s.piano)) continue;
    let lavoro = daPlanimetria(documento, s.piano, proposta);
    const aggiunti = new Set<string>();
    const ambienti = new Set(scene.filter(t => t.pianta === s.pianta).map(t => t.locale));
    for (const id of ambienti) {
      const esito = arredaStanza(lavoro, id, proposta ? "progetto" : "fatto", undefined, { stile });
      lavoro = esito.pianta;
      esito.aggiunti.forEach(k => aggiunti.add(k));
    }
    // Nessuna ipotesi su nuovi impianti e sanitari o accessori di una doccia inesistente.
    const esclusi = new Set(["doccia", "vasca", "wc", "bidet", "lavabo", "lavatrice", "scaldasalviette", "cestello_doccia", "portarotolo"]);
    const nuovi = (lavoro.elementi ?? []).filter(e => aggiunti.has(e.id) && !esclusi.has(e.tipo)).map(e => ({
      ...e, localeId: e.localeId ?? undefined,
      modello: stile === "organico" && e.tipo === "comodino" && e.larghezza >= 45 ? "tavolino-spalla" : e.modello,
    }));
    const elementi = s.pianta.elementi.map(e => {
      if (e.modello || e.trattiSimbolo || !e.localeId || !ambienti.has(e.localeId)) return e;
      const tipo = e.tipo;
      if (tipo === "divano" && !e.colore && (e.larghezza ?? 0) >= 210 && (e.profondita ?? 0) >= 80)
        return { ...e, modello: stile === "organico" ? "divano-salotto" : "divano-velluto-glam" };
      if (tipo.startsWith("letto_")) return { ...e, modello: stile === "organico" ? "lino_trapuntato" : "testiera_rovere" };
      if (tipo === "lavabo") return { ...e, modello: stile === "organico" ? "incasso_rovere" : "appoggio" };
      return e;
    });
    copie.set(s.pianta, { ...s.pianta, elementi: [...elementi, ...nuovi] });
  }
  return scene.map(s => ({ ...s, pianta: copie.get(s.pianta) ?? s.pianta }));
}
