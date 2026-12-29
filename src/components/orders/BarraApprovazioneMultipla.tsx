/**
 * Approvazione a lotti dei rapportini scelti nell'elenco. Il giro (conferma, avanzamento, riepilogo) è quello di
 * `BarraControlloMultiplo`, lo stesso dei Rendiconti; qui resta come si approva. Il singolo resta nel popup.
 */
import { useQueryClient } from "@tanstack/react-query";
import { BarraControlloMultiplo, type DocumentoScelto } from "@/components/orders/BarraControlloMultiplo";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useWorkReportAuthorization } from "@/hooks/useWorkReportAuthorization";
import { approvaRapportini } from "@/lib/campo/approvaMolti";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export type RapportinoScelto = DocumentoScelto;

export function BarraApprovazioneMultipla({ scelti, onSvuota, onApri, onFinito, onInCorso, risolto, tutti, inFondo = false }: {
  scelti: RapportinoScelto[];
  onSvuota: () => void;
  onApri: (id: string) => void;
  /** Dopo ogni lotto: rilegge l'elenco. */
  /** Con gli id approvati davvero. */
  onFinito: (approvati: string[]) => void;
  onInCorso?: (inCorso: boolean) => void;
  risolto?: (id: string) => boolean;
  tutti?: { quanti: number; onScegli: () => void };
  inFondo?: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { user, effectiveCompany } = useAuth();
  const { canViewCosts } = usePermissions();
  const authorization = useWorkReportAuthorization();
  const companyId = effectiveCompany?.id;
  const n = (v: number) => v.toLocaleString(intlCampo());
  if (!companyId || !user) return null;
  return (
    <BarraControlloMultiplo scelti={scelti} onSvuota={onSvuota} onApri={(r) => onApri(r.id)} onInCorso={onInCorso} risolto={risolto} tutti={tutti} inFondo={inFondo}
      esegui={async (r) => {
        const [e] = await approvaRapportini({ companyId, userId: user.id, mostraCosti: canViewCosts, granular: authorization.explicit("approve") }, [{ id: r.id, orderId: r.orderId }]);
        return e.esito === "approvato" ? { id: r.id, fatto: true } : { id: r.id, fatto: false, motivo: e.motivo };
      }}
      onFinito={(lotto, fatti) => {
        for (const o of new Set(lotto.map((r) => r.orderId))) refreshWorkQueries(qc, o, companyId);
        onFinito(fatti);
      }}
      testi={{
        azione: scelti.length === 1 ? t("Approva 1 rapportino") : t("Approva {n} rapportini", { n: n(scelti.length) }),
        domanda: inFondo ? undefined : t("Rapportini da approvare: {n} · Cantieri: {cantieri}", { n: n(scelti.length), cantieri: n(new Set(scelti.map((r) => r.orderId)).size) }),
        conferma: t("Sì, approva"),
        fatti: (x) => t("{n} approvati", { n: x }),
        saltati: t("Chi ha avvisi da guardare resta in attesa, di proposito: aprilo e confermali tu."),
        elencoSaltati: t("Rapportini lasciati in attesa"),
        fermato: t("Approvazione fermata"),
      }} />
  );
}
