import { useState } from "react";
import type { CompanyStructureResult } from "@/hooks/controlloGestione/useCompanyStructure";
import { FiscalPeriodControl } from "@/components/fatturazione/FiscalPeriodControl";
import { usePermissions } from "@/hooks/usePermissions";
import { formatCurrency as euro } from "@/lib/formatters";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/** Costi generali che il riparto non comprende: detti qui e nella scheda della commessa. */
export function AvvisiStruttura({ dati }: { dati: Pick<CompanyStructureResult, "fuoriRiparto" | "storni"> }) {
  const t = useT();
  const { fuoriRiparto, storni } = dati;
  return (
    <>
      {fuoriRiparto?.righe > 0 && (
        <p className="text-sm text-orange-800">
          {t("Spese generali variabili o una tantum fuori dalla quota di struttura: {n}, per {importo}. Il margine dopo struttura non le comprende.", {
            n: fuoriRiparto.righe, importo: euro(fuoriRiparto.totale),
          })}
        </p>
      )}
      {storni?.righe > 0 && (
        <p role="alert" className="text-sm text-orange-800">
          {t("Costi con importo negativo: {n}, per {importo}. Il riparto non li sottrae: registrali come note di credito.", {
            n: storni.righe, importo: euro(storni.totale),
          })}
        </p>
      )}
    </>
  );
}

/** I mesi della struttura: quanto è maturato, a chi è andato, quali sono congelati e cosa resta fuori. */
export function MesiStruttura({ dati }: { dati: CompanyStructureResult }) {
  const t = useT();
  const { isAdmin, solaLettura } = usePermissions();
  const puoChiudere = isAdmin && !solaLettura;
  const [scelto, scegli] = useState<string | null>(null);
  const mesi = [...(dati.storico?.quadrature ?? [])].reverse();
  return (
    <>
      <AvvisiStruttura dati={dati} />
      {mesi.length > 0 && (
        <details className="rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer font-medium">{t("Struttura mese per mese")}</summary>
          <p className="my-2 text-muted-foreground">
            {t("Fissi e personale d'ufficio maturati fino a oggi. I giorni senza cantieri restano in azienda. Un mese aperto si ricalcola quando cambiano commesse o costi; un mese congelato no.")}
          </p>
          <div className="overflow-auto">
            <table className="w-full whitespace-nowrap text-right tabular-nums">
              <thead>
                <tr>
                  {[t("Mese"), t("Maturato"), t("Commesse"), t("In azienda"), t("Giorni senza cantieri"), t("Stato")].map((nome) => (
                    <th key={nome} className="p-2">{nome}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {mesi.map((q) => {
                  const stato = q.calcolataIl
                    ? t("Congelato il {data}", { data: new Date(q.calcolataIl).toLocaleDateString(intlCampo()) })
                    : t("Aperto, ricalcolato");
                  return (
                    <tr className="border-t" key={q.mese}>
                      <th className="p-2">{q.mese}</th>
                      <td>{euro(q.origine)}</td>
                      <td>{euro(q.attribuito)}</td>
                      <td>{euro(q.azienda)}</td>
                      <td>{q.giorniScoperti}</td>
                      <td className="pl-2">
                        {puoChiudere && q.mese < dati.today.slice(0, 7) ? (
                          <button type="button" className="text-primary underline-offset-2 hover:underline" aria-expanded={scelto === q.mese}
                            onClick={() => scegli(scelto === q.mese ? null : q.mese)}>
                            {stato}
                          </button>
                        ) : stato}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {scelto && (
            <div className="mt-3" role="group" aria-label={scelto}>
              <p className="mb-2 font-medium">{scelto}</p>
              <FiscalPeriodControl key={scelto} anno={Number(scelto.slice(0, 4))} mese={Number(scelto.slice(5))} canManage />
            </div>
          )}
        </details>
      )}
    </>
  );
}
