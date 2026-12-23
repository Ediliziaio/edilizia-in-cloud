/** Quali blocchi di una dashboard si vedono davvero: chi guarda può non avere un'area, o essere al telefono. */
import type { AreePronte } from "@/components/dashboard/AreeInUso";
import { presente } from "@/components/dashboard/areaPronta";
import { definizioneRiquadro, type Blocco, type VoceNumero } from "@/lib/cruscotto/blocchi";
import type { DashboardWidget, ResolvedWidget } from "@/lib/dashboardBuilder/types";

/** Il database rifiuta la metrica a chi non ha il permesso: per lui il riquadro non esiste, non è un errore. */
export const negata = (r: ResolvedWidget | undefined) => r?.status === "error" && /permesso|insufficient role|42501/i.test(r.error ?? "");

const vedeWidget = (w: DashboardWidget, aree: AreePronte) => w.type === "text_markdown" || !negata(aree.metriche[w.id]);
const vedeVoce = (v: VoceNumero, aree: AreePronte) => ("widget" in v
  ? vedeWidget(v.widget, aree)
  : presente(aree.pronte[v.area]?.numeri[v.numero]) || aree.inArrivo(v.area));

function visto(b: Blocco, aree: AreePronte, telefono: boolean): Blocco | null {
  if (b.tipo === "titolo") return b;
  if (b.tipo === "widget") return vedeWidget(b.widget, aree) ? b : null;
  if (b.tipo === "numeri") {
    const voci = b.voci.filter((v) => vedeVoce(v, aree));
    return voci.length > 0 ? { ...b, voci } : null;
  }
  if (telefono && definizioneRiquadro(b.area, b.riquadro)?.soloComputer) return null;
  return presente(aree.pronte[b.area]?.pannelli[b.riquadro]) || aree.inArrivo(b.area) ? b : null;
}

/** I blocchi da disegnare, coi soli numeri che si vedono. Un titolo rimasto senza niente sotto non c'è. */
export function daMostrare(blocchi: readonly Blocco[], aree: AreePronte, telefono: boolean): Blocco[] {
  const esito: Blocco[] = [];
  let titolo: Blocco | null = null;
  for (const b of blocchi) {
    if (b.tipo === "titolo") { titolo = b; continue; }
    const v = visto(b, aree, telefono);
    if (!v) continue;
    if (titolo) esito.push(titolo);
    titolo = null;
    esito.push(v);
  }
  return esito;
}
