/**
 * A chi si telefona nel periodo: contatti nuovi (creati nel periodo) o già in archivio, quanti rispondono e
 * quanto sono vecchi i contatti chiamati. Dati da get_callcenter_lead_handling.
 */
import { PhoneCall } from "lucide-react";
import { Attesa, BarreConfronto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { numeroReport, percentoReport, useDurata } from "@/components/reporting/PezziReport";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import type { LeadHandling } from "@/hooks/useCallCenterReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function LavorazioneLeadPanel({ data, isLoading }: { data: LeadHandling | null | undefined; isLoading: boolean }) {
  const t = useT();
  const durata = useDurata();
  return (
    <Pannello icona={PhoneCall} titolo={t("A chi si telefona")} tinta="arancio">
      {isLoading ? <Attesa righe={4} /> : !data || data.chiamate_totali === 0 ? (
        <Vuoto>{t("Nessuna chiamata nel periodo. Si registrano dalla scheda del contatto o della trattativa.")}</Vuoto>
      ) : (
        <div className="space-y-4">
          <FasciaNumeri>
            <Dato nome={t("Contatti nuovi")} valore={numeroReport(data.chiamate_nuovi)} nota={t("chiamate · risponde il {percentuale}", { percentuale: percentoReport(data.tasso_risposta_nuovi) })} />
            <Dato nome={t("Contatti in archivio")} valore={numeroReport(data.chiamate_vecchi)} nota={t("chiamate · risponde il {percentuale}", { percentuale: percentoReport(data.tasso_risposta_vecchi) })} />
            <Dato nome={t("Tempo alla prima risposta")} valore={durata(data.tempo_medio_primo_contatto_ore == null ? null : data.tempo_medio_primo_contatto_ore * 60)} nota={t("solo contatti nuovi")} />
          </FasciaNumeri>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{t("Quanto è vecchio il contatto quando lo si chiama")}</p>
            <BarreConfronto righe={[
              { id: "7", nome: t("Fino a 7 giorni"), n: data.chiamate_eta_0_7 },
              { id: "30", nome: t("Da 8 a 30 giorni"), n: data.chiamate_eta_8_30 },
              { id: "60", nome: t("Da 31 a 60 giorni"), n: data.chiamate_eta_31_60 },
              { id: "oltre", nome: t("Oltre 60 giorni"), n: data.chiamate_eta_oltre_60 },
            ].map((r) => ({ id: r.id, nome: r.nome, valore: r.n, testo: numeroReport(r.n) }))} />
          </div>
        </div>
      )}
    </Pannello>
  );
}

export default LavorazioneLeadPanel;
