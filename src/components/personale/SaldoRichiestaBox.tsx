/** Per chi approva: quanto resta alla persona adesso e quanto resterebbe dopo. */
import { useContrattiPersonale } from "@/hooks/useContrattiPersonale";
import { useHrFestivita } from "@/hooks/useHrFestivita";
import { oggiRoma } from "@/hooks/useOperai";
import { useRegistroPersonale } from "@/hooks/useRegistroPersonale";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { MovimentoEdile, RigaRegistro } from "@/lib/personale/registroEdile";
import { saldoRichiesta, type Impedimento, type TipoConSaldo } from "@/lib/personale/saldoRichiesta";
import type { HrProfilo } from "@/types/hr";

type Props = {
  companyId: string; persona: HrProfilo;
  richiesta: { tipo: TipoConSaldo; data_inizio: string; data_fine: string; ore_richieste: number | null };
};

/** In elenco, una parola sola: quanto resterebbe dopo. Se il conto non si può fare lo dice, senza inventare un numero. */
export function SaldoRiga({ companyId, persona, richiesta }: Props) {
  const t = useT();
  const registro = useRegistroPersonale(companyId, persona.id);
  const contratti = useContrattiPersonale(companyId, persona.id);
  const festivita = useHrFestivita();
  if ([registro, contratti, festivita].some((q) => q.isLoading || q.isError)) return null;
  const s = saldoRichiesta({
    richiesta, persona, movimenti: (registro.data ?? []).filter((r) => r.tipo === "movimento") as RigaRegistro<MovimentoEdile>[],
    contratti: contratti.data ?? [], festivita: festivita.data ?? [], oggi: oggiRoma(),
  });
  if (s.impedimento || s.dopo === null) return <span className="text-orange-700 dark:text-orange-300">{t("Saldo da controllare")}</span>;
  const quanto = `${s.dopo.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} ${s.unita === "giorni" ? t("giorni") : t("ore")}`;
  return <span className={s.dopo < 0 ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground"}>{t("Resta dopo")}: <span className="tabular-nums">{quanto}</span></span>;
}

export function SaldoRichiestaBox({ companyId, persona, richiesta }: Props) {
  const t = useT();
  const registro = useRegistroPersonale(companyId, persona.id);
  const contratti = useContrattiPersonale(companyId, persona.id);
  const festivita = useHrFestivita();
  const fonti = [registro, contratti, festivita];
  if (fonti.some((q) => q.isLoading)) return <p role="status" className="text-xs text-muted-foreground">{t("Caricamento…")}</p>;
  if (fonti.some((q) => q.isError)) return <HrQueryError label={t("Saldo non disponibile")} onRetry={() => fonti.forEach((q) => void q.refetch())} />;
  const s = saldoRichiesta({
    richiesta, persona, movimenti: (registro.data ?? []).filter((r) => r.tipo === "movimento") as RigaRegistro<MovimentoEdile>[],
    contratti: contratti.data ?? [], festivita: festivita.data ?? [], oggi: oggiRoma(),
  });
  const scrivi = (n: number | null) => n === null ? "—" : n === 1 && s.unita === "giorni" ? t("1 giorno")
    : `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} ${s.unita === "giorni" ? t("giorni") : t("ore")}`;
  const motivi: Record<Impedimento, string> = {
    contratto: t("Manca il contratto collettivo nella scheda: finché non c'è, la richiesta non si può approvare."),
    calendario: t("Mancano i giorni di lavoro o le ore al giorno nella scheda: finché non ci sono, la richiesta non si può approvare."),
    nessun_giorno: t("In questo periodo non ci sono giorni di lavoro."),
    troppe_ore: t("Le ore chieste sono più di quelle di lavoro nel periodo."),
    parziale: t("Una richiesta di poche ore vale per un solo giorno: serve una richiesta per ogni giorno."),
  };
  const avviso = s.impedimento ? motivi[s.impedimento] : s.dopo! < 0 ? t("Il saldo va sotto zero: l'approvazione può essere bloccata.") : null;
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-3 gap-2 rounded-lg bg-muted p-3 text-sm">
        {([[t("Saldo attuale"), s.attuale], [t("Questa richiesta"), s.consumo], [t("Resta dopo"), s.dopo]] as const).map(([nome, n]) => (
          <div key={nome}><dt className="text-xs text-muted-foreground">{nome}</dt><dd className="font-semibold tabular-nums">{scrivi(n)}</dd></div>
        ))}
      </dl>
      {avviso && <p role="alert" className="text-xs text-orange-800">{avviso}</p>}
    </div>
  );
}
