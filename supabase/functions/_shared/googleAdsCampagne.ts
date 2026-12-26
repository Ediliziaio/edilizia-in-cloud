/**
 * Una campagna letta da Google Ads diventa una riga di `google_ads_campaigns`.
 *
 * La tabella vera è quella di `20260522153000_google_ads_scaffold`: canale e stato
 * hanno un elenco chiuso di valori, il budget è in centesimi e la chiave è
 * (company_id, google_campaign_id). La sincronizzazione scriveva invece le
 * colonne di un secondo `CREATE TABLE IF NOT EXISTS` mai avvenuto, e falliva sempre.
 */
export interface CampagnaGoogle {
  campaign?: {
    id?: string; name?: string; status?: string;
    advertisingChannelType?: string; biddingStrategyType?: string;
    startDate?: string; endDate?: string;
  };
  campaignBudget?: { amountMicros?: string; totalAmountMicros?: string };
}

export interface RisultatiCampagna {
  impressions: bigint; clicks: bigint; costMicros: bigint;
  conversions: number; conversionsValue: number;
}

/** I canali ammessi dal vincolo della tabella. */
const CANALI = new Set(["SEARCH", "DISPLAY", "VIDEO", "SHOPPING", "PERFORMANCE_MAX", "LOCAL_SERVICES"]);

const STATI: Record<string, string> = { ENABLED: "active", PAUSED: "paused", REMOVED: "archived" };

/** La riga da salvare, o null se la tabella non può contenerla (senza id, o di un canale non previsto). */
export function rigaCampagnaGoogle(
  c: CampagnaGoogle,
  risultati: RisultatiCampagna | undefined,
  chi: { companyId: string; adesso: string; giorni: number },
) {
  const camp = c.campaign;
  const canale = camp?.advertisingChannelType ?? "";
  if (!camp?.id || !CANALI.has(canale)) return null;
  const micros = c.campaignBudget?.amountMicros;
  return {
    company_id: chi.companyId,
    google_campaign_id: String(camp.id),
    name: camp.name || `Campagna ${camp.id}`,
    status: STATI[camp.status ?? ""] ?? "paused",
    advertising_channel: canale,
    bidding_strategy_type: camp.biddingStrategyType ?? null,
    start_date: camp.startDate || null,
    end_date: camp.endDate || null,
    daily_budget_cents: micros ? Math.round(Number(micros) / 10_000) : null,
    last_synced_at: chi.adesso,
    raw: {
      ...c,
      risultati: risultati ? {
        giorni: chi.giorni,
        impressions: Number(risultati.impressions),
        clicks: Number(risultati.clicks),
        cost_micros: Number(risultati.costMicros),
        conversions: risultati.conversions,
        conversions_value: risultati.conversionsValue,
      } : null,
    },
  };
}
