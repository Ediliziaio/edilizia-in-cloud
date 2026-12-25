/**
 * Genera e scarica il PDF di riepilogo di un F24. `@react-pdf/renderer` e il documento arrivano con un
 * import dinamico al primo clic (sono il pezzo pesante del bundle), come per il rendiconto.
 */
import { supabase } from "@/integrations/supabase/client";
import { caricaDatiSocietari, righeSocietarie } from "../../../supabase/functions/_shared/datiSocietari";
import { NOMI_MESI } from "@/lib/paghe/lettoreBustePaga";
import type { RigaF24 } from "@/lib/paghe/riepilogoF24";

export interface VersamentoRiepilogo {
  anno: number; mese: number; data_versamento: string; totale_debiti: number; totale_crediti: number; saldo: number;
  quadra_letto: boolean; avvisi: string[]; ritenute_cedolini: number | null; erario_ritenute: number | null; quadra_cedolini: boolean | null;
}

export async function scaricaRiepilogoF24(companyId: string, nomeAzienda: string, v: VersamentoRiepilogo, righe: RigaF24[], stato: { testo: string | null; pagato: boolean }): Promise<void> {
  const [{ pdf }, { RiepilogoF24PDF }, societari, logoAz, logoAnag] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/components/personale/RiepilogoF24PDF"),
    caricaDatiSocietari(supabase, companyId),
    supabase.from("companies").select("logo_url, brand_primary_color, brand_secondary_color").eq("id", companyId).maybeSingle(),
    supabase.from("anagrafica_azienda").select("logo_url").eq("company_id", companyId).maybeSingle(),
  ]);
  const blob = await pdf(
    RiepilogoF24PDF({
      azienda: {
        name: societari?.ragioneSociale || nomeAzienda,
        logo_url: (logoAnag.data as { logo_url?: string | null } | null)?.logo_url || (logoAz.data as { logo_url?: string | null } | null)?.logo_url || null,
        colore: (logoAz.data as { brand_primary_color?: string | null } | null)?.brand_primary_color ?? null,
        coloreSecondario: (logoAz.data as { brand_secondary_color?: string | null } | null)?.brand_secondary_color ?? null,
      },
      societarie: righeSocietarie(societari), companyId,
      titoloMese: `${NOMI_MESI[v.mese - 1].toLowerCase()} ${v.anno}`,
      dataVersamento: v.data_versamento, statoPagamento: stato.testo, pagato: stato.pagato, righe,
      totaleDebiti: Number(v.totale_debiti), totaleCrediti: Number(v.totale_crediti), saldo: Number(v.saldo),
      quadraLetto: v.quadra_letto, ritenuteF24: v.erario_ritenute, ritenuteCedolini: v.ritenute_cedolini, quadraCedolini: v.quadra_cedolini, avvisi: v.avvisi,
    }),
  ).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Riepilogo-F24-${v.anno}-${String(v.mese).padStart(2, "0")}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
