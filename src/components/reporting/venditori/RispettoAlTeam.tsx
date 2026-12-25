import { Users } from "lucide-react";
import { Pannello } from "@/components/dashboard/PezziCruscotti";
import { TABELLA_REPORT, importoReport, numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { VendorKPI } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { aggregateTeamKPI } from "@/lib/reporting/venditoriRegole";

/** Un venditore accanto alla media del team: i tassi del team dai conteggi, le quantità divise per i venditori. */
export function RispettoAlTeam({ scelto, tutti }: { scelto: VendorKPI | null; tutti: VendorKPI[] }) {
  const t = useT();
  const team = aggregateTeamKPI(tutti);
  if (!scelto || !team || tutti.length < 2) return null;
  const euro = (k: VendorKPI) => (k.opp_vinte > 0 ? importoReport(Math.round(k.importo_medio_chiusura) * 100) : "—");
  const righe: [string, string, string][] = [
    [t("Trattative vinte"), numeroReport(scelto.opp_vinte), numeroReport(team.opp_vinte / tutti.length)],
    [t("Vinte su chiuse"), percentoReport(scelto.tasso_chiusura), percentoReport(team.tasso_chiusura)],
    [t("Importo medio"), euro(scelto), euro(team)],
    [t("Appuntamenti fatti sui fissati"), percentoReport(scelto.tasso_show_up), percentoReport(team.tasso_show_up)],
    [t("Vendite sugli appuntamenti fatti"), percentoReport(scelto.tasso_app_to_close), percentoReport(team.tasso_app_to_close)],
    [t("Nuovi contatti"), numeroReport(scelto.nuovi_contatti), numeroReport(team.nuovi_contatti / tutti.length)],
  ];
  return (
    <Pannello icona={Users} titolo={t("Rispetto al team")}>
      <div className={TABELLA_REPORT}>
        <Table>
          <TableHeader><TableRow><TableHead /><TableHead className="text-right">{scelto.nome_agente}</TableHead><TableHead className="text-right">{t("Media del team")}</TableHead></TableRow></TableHeader>
          <TableBody>{righe.map(([nome, suo, medio]) => (
            <TableRow key={nome}><TableCell className="text-muted-foreground">{nome}</TableCell><TableCell className="text-right font-bold tabular-nums">{suo}</TableCell><TableCell className="text-right tabular-nums">{medio}</TableCell></TableRow>
          ))}</TableBody>
        </Table>
      </div>
    </Pannello>
  );
}
