/**
 * Conferma UN rendiconto scelto nell'elenco, senza aprirlo (28/12/2026). Prima si rilegge: se un collega l'ha cambiato
 * mentre era scelto non si conferma alla cieca un importo che nessuno ha visto. Righe vuote e senza prezzo le rifiuta
 * comunque il database; qui si dice il motivo in chiaro.
 */
import { supabase } from "@/integrations/supabase/client";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { confermaRendiconto } from "./rendicontiGiornalieri";
import type { RendicontoAzienda } from "./rendicontiAzienda";

type Visto = Pick<RendicontoAzienda, "id" | "totale" | "righe" | "senza_prezzo">;
type Letto = Visto & { stato: string };
type Esito = { id: string; fatto: true } | { id: string; fatto: false; motivo: string };
type Traduci = (s: string, v?: Record<string, string | number>) => string;

const db = supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => { maybeSingle: () => PromiseLike<{ data: Letto | null; error: unknown }> } } } };

export async function confermaScelto(visto: Visto, t: Traduci = (s) => s): Promise<Esito> {
  const id = visto.id, no = (motivo: string): Esito => ({ id, fatto: false, motivo });
  try {
    const { data, error } = await db.from("v_rendiconti_giornalieri").select("id, stato, totale, righe, senza_prezzo").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) return no(t("Non c'è più, o non lo puoi vedere."));
    if (data.stato === "confermato") return { id, fatto: true };
    if (data.stato !== "bozza") return no(t("È stato annullato."));
    if (Math.abs(Number(data.totale) - visto.totale) > 0.004 || Number(data.righe) !== visto.righe) return no(t("È cambiato mentre lo guardavi: aprilo e controllalo."));
    if (Number(data.righe) === 0) return no(t("Non ha righe."));
    if (Number(data.senza_prezzo) > 0) return no(t("{n} senza prezzo", { n: Number(data.senza_prezzo) }));
    await confermaRendiconto(id);
    return { id, fatto: true };
  } catch (e) {
    return no(messaggioErrore(e, t("Non confermato: riprova.")));
  }
}
