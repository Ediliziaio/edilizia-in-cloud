/**
 * «Chi fa cosa» nella pagina Rapportini e presenze: operaio, capo, ufficio e giornale
 * con le regole che si stanno guardando (anche quelle non ancora salvate), così il
 * titolare vede subito cosa cambia per ognuno. Il testo viene da `chiFaCosa`.
 */
import { Link } from "react-router-dom";
import { ArrowUpRight, ClipboardCheck, HardHat, NotebookPen, UserRound } from "lucide-react";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { chiFaCosa, type RuoloChiFaCosa } from "@/lib/campo/chiFaCosa";
import type { RegoleCampo } from "@/lib/campo/regoleCampo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { traduciMessaggio } from "@/lib/campo/lingua/traduciMessaggio";

const ICONE: Record<RuoloChiFaCosa, typeof UserRound> = {
  operaio: UserRound,
  capo: HardHat,
  ufficio: ClipboardCheck,
  giornale: NotebookPen,
};

export function ChiFaCosaRiquadro({
  regole, modificato, evidenziata, linkVisibili = {}, bozzaSerale,
}: {
  regole: RegoleCampo; modificato: boolean; evidenziata?: boolean;
  /** La bozza serale del giornale è accesa? `undefined` finché non si sa. */
  bozzaSerale?: boolean;
  /** Il link si mostra solo a chi può aprire quella pagina: altrimenti porta a un «accesso negato». */
  linkVisibili?: Partial<Record<RuoloChiFaCosa, boolean>>;
}) {
  const t = useT();
  return (
    <SezioneImpostazione
      id="chi-fa-cosa"
      evidenziata={evidenziata}
      titolo={t("Chi fa cosa")}
      descrizione={modificato
        ? t("Con le scelte non ancora salvate: diventa vero quando salvi.")
        : undefined}
    >
      <div className="grid gap-x-6 gap-y-3 px-4 py-3 sm:grid-cols-2" data-testid="chi-fa-cosa">
        {chiFaCosa(regole, { bozzaSerale }).map(({ ruolo, titolo, righe, link }) => {
          const Icona = ICONE[ruolo];
          return (
            <div key={ruolo} className="min-w-0" aria-label={t(titolo)} role="group">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Icona className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />{t(titolo)}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                {righe.map((r) => <li key={r}>{traduciMessaggio(r, t)}</li>)}
              </ul>
              {linkVisibili[ruolo] && link && (
                <Link to={link.to} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline">
                  {t(link.testo)}<ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </SezioneImpostazione>
  );
}
