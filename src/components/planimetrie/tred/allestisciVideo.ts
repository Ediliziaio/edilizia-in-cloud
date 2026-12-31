import type { Planimetria } from "../../../../shared/planimetrie/modello";
import type { ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import type { PiantaPer3D } from "@/lib/planimetrie/tred";
import { daPlanimetria } from "../editor/adattatore";
import { arredaStanza } from "../editor/arreda";

const dettagli: Record<string, string> = {
  pianta_vaso: "pianta-haworthia", sedia: "sedia-pelle", poltrona: "poltrona-lounge",
  scrivania: "scrivania-ufficio", tavolo: "tavolo-massello", pouf: "pouf-ottomana",
  armadio: "cannettato", comodino: "quercia_globo", tavolino: "tavolino-intarsio",
  specchio_parete: "retroilluminato",
};

export type StileVideo = "originale" | "organico" | "contemporaneo";

/** Proposta solo se la parete alle spalle è continua e libera da aperture. */
function versoCucina(pianta: PiantaPer3D, e: PiantaPer3D["elementi"][number]) {
  const rad = e.rotazione * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  const mezzo = (e.larghezza ?? 0) / 2;
  for (const m of pianta.muri) {
    const dx = m.b.x - m.a.x, dy = m.b.y - m.a.y;
    const lunghezza = Math.hypot(dx, dy);
    if (lunghezza < mezzo * 2 || m.altezza < 220 || Math.abs(dy * c - dx * s) > .01 * lunghezza) continue;
    const x = e.centro.x - m.a.x, y = e.centro.y - m.a.y;
    const distanza = y * c - x * s;
    const spazio = Math.abs(distanza) - (m.spessore + (e.profondita ?? 0)) / 2;
    const t = (x * dx + y * dy) / lunghezza;
    if (spazio < -2 || spazio > 10 || t < mezzo || t > lunghezza - mezzo) continue;
    if (pianta.aperture.some(a => a.muroId === m.id && Math.abs(a.posizione - t) < mezzo + a.larghezza / 2)) continue;
    return distanza < 0 ? (e.rotazione + 180) % 360 : e.rotazione;
  }
}

/** Solo per la regia locale. La bozza, il computo e gli input AI mantengono gli elementi del documento. */
export function allestisciVideo(documento: Planimetria, scene: ScenaCasa[], stile: StileVideo, proposta?: string) {
  if (stile === "originale") return scene;
  const copie = new Map<PiantaPer3D, PiantaPer3D>();
  for (const s of scene) {
    if (copie.has(s.pianta) || !documento.livelli.some(l => l.id === s.piano)) continue;
    let lavoro = daPlanimetria(documento, s.piano, proposta);
    const aggiunti = new Map<string,string>();
    const ambienti = new Set(scene.filter(t => t.pianta === s.pianta).map(t => t.locale));
    for (const id of ambienti) {
      const esito = arredaStanza(lavoro, id, proposta ? "progetto" : "fatto", undefined, { stile });
      lavoro = esito.pianta;
      esito.aggiunti.forEach(k => aggiunti.set(k,id));
    }
    // Nessuna ipotesi su nuovi impianti e sanitari o accessori di una doccia inesistente.
    const esclusi = new Set(["doccia", "vasca", "wc", "bidet", "lavabo", "lavatrice", "scaldasalviette", "cestello_doccia", "portarotolo"]);
    const nuovi = (lavoro.elementi ?? []).filter(e => aggiunti.has(e.id) && !esclusi.has(e.tipo)).map(e => ({
      ...e, localeId: e.localeId ?? aggiunti.get(e.id),
      modello: e.tipo === "pianta_vaso" ? dettagli.pianta_vaso
        : stile === "organico" && e.tipo === "comodino" && e.larghezza >= 45 ? "tavolino-spalla"
        : stile === "contemporaneo" && e.tipo === "tavolino" ? dettagli.tavolino : e.modello,
    }));
    const elementi = s.pianta.elementi.map(e => {
      if (e.modello || e.trattiSimbolo || !e.localeId || !ambienti.has(e.localeId)) return e;
      const tipo = e.tipo;
      if (["cucina", "cucina_lineare"].includes(tipo) && !e.colore && !e.alzateCad &&
        (e.larghezza ?? 0) >= 180 && (e.profondita ?? 0) >= 55) {
        const rotazione = versoCucina(s.pianta, e);
        if (rotazione !== undefined)
          return { ...e, rotazione, modello: stile === "organico" ? "rovere_nicchie" : "pensili_led" };
      }
      if (Object.hasOwn(dettagli, tipo) && !e.colore && !e.alzateCad)
        return { ...e, modello: dettagli[tipo] };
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
