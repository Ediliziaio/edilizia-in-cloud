/** Le sezioni delle scelte del bagno e il loro riepilogo, con le stesse parole dei pulsanti. */
import type { ConfigurazioneBagno } from "@/modules/render-bagno/lib/types";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import {
  BATHTUB_TYPE_OPTIONS, FAUCET_FINISH_OPTIONS, INTERVENTO_OPTIONS, LIGHTING_OPTIONS, QUICK_PAINT_PRESETS, SANITARY_COLOR_OPTIONS,
  SHOWER_TYPE_OPTIONS, TILE_EFFECTS, TILE_FORMATS, TOILET_TYPE_OPTIONS, TOWEL_WARMER_ACTION_OPTIONS, TOWEL_WARMER_FINISH_OPTIONS,
  TOWEL_WARMER_TYPE_OPTIONS, VANITY_STYLE_OPTIONS, VANITY_TOP_OPTIONS,
} from "./opzioniBagno";

type T = (frase: string, valori?: Record<string, string | number>) => string;
type Voce = keyof ConfigurazioneBagno["sostituzione"];

const nome = (opzioni: readonly { value: string; label: string }[], valore: string | undefined, t: T) => {
  const o = opzioni.find((x) => x.value === valore);
  return o ? t(o.label) : valore?.replace(/_/g, " ");
};
const unisci = (...parti: (string | null | undefined | false)[]) => parti.filter(Boolean).join(" · ");

const VOCI: [Voce, string, (c: ConfigurazioneBagno, t: T) => string][] = [
  ["piastrelle_parete", "Pareti", (c, t) => unisci(nome(TILE_EFFECTS, c.piastrelle_parete.effetto, t), nome(TILE_FORMATS, c.piastrelle_parete.formato, t))],
  ["pavimento", "Pavimento", (c, t) => unisci(nome(TILE_EFFECTS, c.pavimento.effetto, t), nome(TILE_FORMATS, c.pavimento.formato, t))],
  ["doccia", "Doccia", (c, t) => unisci(nome(SHOWER_TYPE_OPTIONS, c.doccia.tipo, t))],
  ["vasca", "Vasca", (c, t) => unisci(nome(BATHTUB_TYPE_OPTIONS, c.vasca.tipo, t))],
  ["mobile_bagno", "Mobile", (c, t) => unisci(nome(VANITY_STYLE_OPTIONS, c.vanity.stile, t), nome(VANITY_TOP_OPTIONS, c.vanity.piano, t))],
  ["sanitari", "Sanitari", (c, t) => unisci(c.sanitari.azione_wc === "sostituisci" && nome(TOILET_TYPE_OPTIONS, c.sanitari.tipo_wc, t), nome(SANITARY_COLOR_OPTIONS, c.sanitari.colore, t))],
  ["rubinetteria", "Rubinetti", (c, t) => unisci(nome(FAUCET_FINISH_OPTIONS, c.rubinetteria.finitura, t))],
  ["termoarredo", "Termoarredo", (c, t) => unisci(
    nome(TOWEL_WARMER_ACTION_OPTIONS, c.termoarredo?.azione, t),
    c.termoarredo?.azione !== "rimuovi" && nome(TOWEL_WARMER_TYPE_OPTIONS, c.termoarredo?.tipo, t),
    c.termoarredo?.azione !== "rimuovi" && nome(TOWEL_WARMER_FINISH_OPTIONS, c.termoarredo?.finitura, t),
  )],
  ["illuminazione", "Luci", (c, t) => unisci(nome(LIGHTING_OPTIONS, c.illuminazione_tipo, t))],
  ["parete_colore", "Pittura", (c, t) => c.parete.azione === "mantieni" ? t("Mantieni") : unisci(QUICK_PAINT_PRESETS.some((p) => p.value === c.parete.colore_hex) ? nome(QUICK_PAINT_PRESETS, c.parete.colore_hex, t) : c.parete.colore_hex)],
];

export function sezioniBagno(c: ConfigurazioneBagno): VoceSezione[] {
  return [
    { id: "tipo", nome: "Intervento" },
    ...VOCI.map(([id, n]) => ({ id, nome: n, modificata: c.sostituzione[id] === true })),
    { id: "riepilogo", nome: "Riepilogo" },
  ];
}

export function riepilogoBagno(c: ConfigurazioneBagno, t: T): RigaRiepilogo[] {
  return [
    { sezione: "tipo", nome: t("Intervento"), valore: nome(INTERVENTO_OPTIONS, c.tipo_intervento, t) ?? null },
    ...VOCI.map(([id, n, valore]) => ({ sezione: id, nome: t(n), valore: c.sostituzione[id] ? valore(c, t) : null })),
  ];
}
