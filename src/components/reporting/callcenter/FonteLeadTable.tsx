/** Da dove arrivano i contatti che rispondono e fissano un appuntamento. Il giudizio si dà solo con abbastanza casi. */
import { Megaphone } from "lucide-react";
import { Attesa, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { TABELLA_REPORT, numeroReport, percentoReport, useDurata } from "@/components/reporting/PezziReport";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { FonteLeadPerf } from "@/hooks/useCallCenterReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Con meno contatti di così una fonte non è né migliore né peggiore delle altre. */
const CASI_MINIMI = 10;

export function FonteLeadTable({ data, isLoading }: { data: FonteLeadPerf[]; isLoading: boolean }) {
  const t = useT();
  const durata = useDurata();
  const righe = [...data].sort((a, b) => (b.appuntamenti - a.appuntamenti) || (b.lead_totali - a.lead_totali));
  const giudicabili = righe.filter((r) => r.lead_totali >= CASI_MINIMI && r.tasso_appuntamento != null).sort((a, b) => b.tasso_appuntamento - a.tasso_appuntamento);
  const migliore = giudicabili[0], peggiore = giudicabili[giudicabili.length - 1];
  return (
    <Pannello icona={Megaphone} titolo={t("Da dove arrivano gli appuntamenti")} nota={t("fonti con almeno 3 contatti")} tinta="cielo">
      {isLoading ? <Attesa righe={5} /> : righe.length === 0 ? (
        <Vuoto>{t("Nessuna fonte con almeno 3 contatti nel periodo. La fonte si scrive nella scheda del contatto.")}</Vuoto>
      ) : (
        <>
          <div className={TABELLA_REPORT}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Fonte")}</TableHead>
                  <TableHead className="text-right">{t("Contatti")}</TableHead>
                  <TableHead className="text-right">{t("Hanno risposto")}</TableHead>
                  <TableHead className="text-right">{t("Appuntamenti")}</TableHead>
                  <TableHead className="text-right">{t("Appuntamenti ogni 100")}</TableHead>
                  <TableHead className="text-right">{t("Tempo alla prima chiamata")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {righe.map((d) => (
                  <TableRow key={d.fonte}>
                    <TableCell className="font-medium">{d.fonte}</TableCell>
                    <TableCell className="text-right tabular-nums">{numeroReport(d.lead_totali)}</TableCell>
                    <TableCell className="text-right tabular-nums">{numeroReport(d.lead_contattati)} <span className="text-xs text-muted-foreground">{percentoReport(d.tasso_contatto)}</span></TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{numeroReport(d.appuntamenti)}</TableCell>
                    <TableCell className="text-right tabular-nums">{numeroReport(d.tasso_appuntamento)}</TableCell>
                    <TableCell className="text-right tabular-nums">{d.lead_contattati > 0 ? durata(d.avg_speed_to_lead_min) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {migliore && peggiore && migliore.tasso_appuntamento > peggiore.tasso_appuntamento && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t("{migliore} porta più appuntamenti di tutte ({a} ogni 100 contatti), {peggiore} meno di tutte ({b}).", { migliore: migliore.fonte, peggiore: peggiore.fonte, a: numeroReport(migliore.tasso_appuntamento), b: numeroReport(peggiore.tasso_appuntamento) })}
            </p>
          )}
        </>
      )}
    </Pannello>
  );
}
