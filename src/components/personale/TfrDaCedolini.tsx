import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  cedoliniDelMese,
  registraQuoteTfr,
  rileggiAccantonamenti,
} from "@/lib/paghe/accantonamentiCedolini";

interface Collegamento {
  documento_id: string;
}

const ore = (n: number) => `${n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * La quota di TFR del mese, i ratei di ferie e permessi e il fondo di previdenza, letti dai cedolini del mese.
 * Sono valori stampati sulla busta: la tabella li mostra, e «Registra le quote» li porta nel registro TFR
 * come «quota maturata» collegata al cedolino. Niente di calcolato qui.
 */
export function TfrDaCedolini({
  company,
  month,
  names,
  links,
  editable,
  closed,
}: {
  company: string;
  month: string;
  names: Map<string, string>;
  links: Collegamento[];
  editable: boolean;
  closed: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [anno, mese] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  const [occupato, setOccupato] = useState<"leggi" | "registra" | null>(null);
  const cedolini = useQuery({
    queryKey: ["payroll-tfr-cedolini", company, month],
    queryFn: () => cedoliniDelMese(company, anno, mese),
  });
  const collegati = useMemo(() => new Set(links.map((l) => l.documento_id)), [links]);
  const righe = useMemo(
    () => [...(cedolini.data ?? [])].sort((a, b) => (names.get(a.hr_profilo_id) ?? "").localeCompare(names.get(b.hr_profilo_id) ?? "", "it")),
    [cedolini.data, names],
  );
  if (!cedolini.data?.length) return null;
  const daLeggere = righe.filter((r) => !r.accantonamenti).length;
  const daRegistrare = righe.filter((r) => r.accantonamenti?.tfrMese && !collegati.has(r.id));
  const totale = righe.reduce((s, r) => s + (r.accantonamenti?.tfrMese ?? 0), 0);

  const aggiorna = () => {
    for (const k of ["payroll-tfr-cedolini", "payroll-movements", "payroll-links", "payroll-balances"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const leggi = async () => {
    setOccupato("leggi");
    try {
      const r = await rileggiAccantonamenti(company, righe);
      if (r.errori) toast.error(t("Non tutti i cedolini si sono potuti rileggere"));
      else if (r.nonLetti) toast.message(t("Alcune buste non riportano la quota TFR in modo leggibile"));
      else toast.success(t("Cedolini riletti"));
      aggiorna();
    } finally {
      setOccupato(null);
    }
  };
  const registra = async () => {
    setOccupato("registra");
    try {
      const r = await registraQuoteTfr(company, daRegistrare);
      if (r.errori.length) toast.error(r.errori[0]);
      else toast.success(t("Quote TFR registrate; nessun pagamento eseguito"));
      aggiorna();
    } finally {
      setOccupato(null);
    }
  };

  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{t("TFR e ratei dai cedolini del mese")}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("Valori stampati sulla busta, non calcolati. La quota TFR si registra come «quota maturata» collegata al cedolino.")}
          </p>
        </div>
        <div className="flex gap-2">
          {daLeggere > 0 && (
            <Button size="sm" variant="outline" disabled={!editable || occupato !== null} onClick={leggi}>
              {occupato === "leggi" ? t("Lettura in corso…") : `${t("Leggi dai cedolini")} (${daLeggere})`}
            </Button>
          )}
          <Button size="sm" disabled={!editable || closed || !daRegistrare.length || occupato !== null} onClick={registra}>
            {occupato === "registra" ? t("Registrazione…") : `${t("Registra le quote TFR")} (${daRegistrare.length})`}
          </Button>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3 font-medium">{t("Persona")}</th>
              <th className="py-1.5 pr-3 text-right font-medium">{t("TFR del mese")}</th>
              <th className="py-1.5 pr-3 text-right font-medium">{t("Ferie residue (ore)")}</th>
              <th className="py-1.5 pr-3 text-right font-medium">{t("Permessi residui (ore)")}</th>
              <th className="py-1.5 pr-3 text-right font-medium">{t("Fondo")}</th>
              <th className="py-1.5 font-medium">{t("Stato")}</th>
            </tr>
          </thead>
          <tbody>
            {righe.map((r) => {
              const a = r.accantonamenti;
              return (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="py-1.5 pr-3">{names.get(r.hr_profilo_id) ?? "—"}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{a?.tfrMese ? formatCurrency(a.tfrMese) : "—"}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{a?.ratei.ferie ? ore(a.ratei.ferie.residui) : "—"}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{a?.ratei.permessi ? ore(a.ratei.permessi.residui) : "—"}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{a?.fondo ? `${a.fondo.nome} ${formatCurrency(a.fondo.importo)}` : "—"}</td>
                  <td className="py-1.5 text-xs">
                    {collegati.has(r.id) ? t("Registrato") : !a ? t("Da leggere") : a.tfrMese ? t("Da registrare") : t("Quota non leggibile")}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t font-medium">
              <td className="py-1.5 pr-3">{t("Totale")}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{formatCurrency(totale)}</td>
              <td colSpan={4} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
