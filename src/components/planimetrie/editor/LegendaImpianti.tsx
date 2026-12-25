import { Fragment } from "react";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { COLORI_LINEE, metriConSfrido, PEZZI_PARTENZA, type LineaImpianto, type PartenzaMancante } from "../../../../shared/planimetrie/impianti.ts";
import { COLORE_RADIANTE } from "../../../../shared/planimetrie/pavimentoRadiante.ts";
import { CATALOGO, type VoceCatalogo } from "./catalogo";
import { NOMI_LINEE } from "./TracciatiImpianti";

export type ReteInPianta = LineaImpianto | "radiante";

/** Le reti disegnate, in una riga sopra la pianta: colore, metri e cosa manca. Un clic nasconde una rete, o mette in mano il pezzo da posare. */
export function LegendaImpianti({ metri, radianteMq, mancano, mancanoPerUnita, nascoste, onCambia, onPosa }: {
  metri: ReadonlyMap<LineaImpianto, number>;
  radianteMq: number;
  mancano: readonly PartenzaMancante[];
  mancanoPerUnita: readonly { partenza: PartenzaMancante; unita: string }[];
  nascoste: ReadonlySet<ReteInPianta>;
  onCambia: (rete: ReteInPianta) => void;
  onPosa?: (voce: VoceCatalogo) => void;
}) {
  const t = useT();
  const reti: { rete: ReteInPianta; nome: string; colore: string; misura: string }[] = [...metri].map(([rete, cm]) => (
    { rete, nome: t(NOMI_LINEE[rete]), colore: COLORI_LINEE[rete], misura: `${metriConSfrido(cm).toLocaleString(intlCampo())} m` }));
  if (radianteMq > 0) reti.push({ rete: "radiante", nome: t("Pavimento radiante"), colore: COLORE_RADIANTE,
    misura: `${radianteMq.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} m²` });
  return <div role="group" aria-label={t("Impianti in pianta")}
    className="flex shrink-0 flex-wrap items-center gap-x-1 border-b px-2 py-1 text-xs max-sm:flex-nowrap max-sm:overflow-x-auto">
    {reti.map(({ rete, nome, colore, misura }) => {
      const nascosta = nascoste.has(rete);
      return <button key={rete} type="button" aria-pressed={!nascosta} title={nascosta ? t("Mostra sulla pianta") : t("Nascondi dalla pianta")}
        onClick={() => onCambia(rete)}
        className={cn("flex h-7 shrink-0 items-center gap-1.5 rounded px-2 hover:bg-muted", nascosta && "text-muted-foreground line-through opacity-60")}>
        <span aria-hidden="true" className="h-1 w-4 rounded-full" style={{ background: colore }} />
        {nome} <span className="tabular-nums text-muted-foreground">{misura}</span>
      </button>;
    })}
    {!reti.length && !mancano.length && <p className="flex h-7 items-center px-2 text-muted-foreground">{t("Posa simboli impianto o aggiungi un pavimento radiante.")}</p>}
    {mancano.length > 0 && <p className="shrink-0 px-2 py-1 text-orange-800">{t("Da aggiungere:")} {mancano.map((m, i) => {
      const unita = mancanoPerUnita.filter(v => v.partenza === m).map(v => v.unita);
      return <Fragment key={m}>{i > 0 && ", "}{CATALOGO.filter(v => PEZZI_PARTENZA[m].includes(v.tipo)).map((voce, j) => <Fragment key={voce.tipo}>
        {j > 0 && ` ${t("oppure")} `}{onPosa ? <button type="button" className="font-medium underline underline-offset-2 hover:text-orange-950"
          title={t("Scegli e poi clicca sul foglio per posarlo.")} onClick={() => onPosa(voce)}>{t(voce.nome)}</button> : t(voce.nome)}
      </Fragment>)}{unita.length > 0 && ` (${unita.join(", ")})`}</Fragment>;
    })}</p>}
    {metri.size > 0 && <span className="ml-auto shrink-0 px-2 text-muted-foreground">{t("Metri con 10% di sfrido")}</span>}
  </div>;
}
