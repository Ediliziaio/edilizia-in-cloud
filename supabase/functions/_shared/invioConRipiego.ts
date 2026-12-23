/**
 * Un'email di servizio al titolare che parte anche se il provider abituale è
 * quello guasto (22/12/2026): si prova il canale scelto e, se non spedisce,
 * l'altro canale. I due canali sono il transazionale e quello del marketing
 * (`viaMarketingProvider`); se usano lo stesso provider, `stessoProvider`.
 *
 * Solo per avvisi a noi: con un timeout ambiguo il ripiego può mandare due
 * copie, e per un allarme è meglio che nessuna.
 */
import { sendEmailUnified, type UnifiedEmailArgs, type UnifiedEmailResult } from "./sendEmailUnified.ts";
import { loadProviderSettings } from "./emailProvider.ts";

export type ArgomentiRipiego =
  & Pick<UnifiedEmailArgs, "to" | "subject" | "html" | "text" | "templateName" | "metadata" | "adminClient">
  & {
    /** Canale preferito: quello del marketing, altrimenti il transazionale. */
    viaMarketingProvider?: boolean;
    /** Provider già noti come guasti: si provano per ultimi. */
    evita?: ReadonlySet<string>;
  };

export async function inviaConRipiego(
  { viaMarketingProvider = false, evita, ...email }: ArgomentiRipiego,
): Promise<UnifiedEmailResult & { ripiego: boolean; stessoProvider: boolean }> {
  const canali = viaMarketingProvider ? [true, false] : [false, true];
  const provider = new Map<boolean, string>();
  for (const marketing of canali) {
    try {
      provider.set(marketing, (await loadProviderSettings(marketing ? "marketing" : "transactional")).provider);
    } catch {
      // impostazioni illeggibili: si prova lo stesso, nell'ordine chiesto
    }
  }
  // Due canali sullo stesso provider non sono una seconda via: lo si dice a chi chiama.
  const stessoProvider = provider.size === 2 && provider.get(true) === provider.get(false);
  if (stessoProvider) console.warn(`[invio con ripiego] marketing e transazionale usano entrambi ${provider.get(true)}`);
  const guasto = (marketing: boolean) => Number(evita?.has(provider.get(marketing) ?? "") ?? false);
  canali.sort((a, b) => guasto(a) - guasto(b));

  let ultimo: UnifiedEmailResult = { ok: false, status: 500, body: { error: "nessun provider email" } };
  for (const marketing of canali) {
    const ripiego = marketing !== viaMarketingProvider;
    try {
      ultimo = await sendEmailUnified({
        ...email,
        companyId: null,
        stream: "transactional",
        skipCredits: true,
        viaMarketingProvider: marketing,
        metadata: { ...email.metadata, ...(ripiego ? { ripiego: stessoProvider ? "stesso_provider" : "altro_provider" } : {}) },
      });
    } catch (e) {
      ultimo = { ok: false, status: 500, body: { error: e instanceof Error ? e.message : String(e) } };
    }
    if (ultimo.ok) return { ...ultimo, ripiego, stessoProvider };
    console.warn(`[invio con ripiego] canale ${marketing ? "marketing" : "transazionale"} non ha spedito:`, JSON.stringify(ultimo.body));
  }
  return { ...ultimo, ripiego: true, stessoProvider };
}
