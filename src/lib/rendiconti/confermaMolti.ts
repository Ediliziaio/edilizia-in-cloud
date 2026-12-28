/**
 * Conferma UN rendiconto scelto nell'elenco, senza aprirlo (28/12/2026). Prima si rilegge: se un collega l'ha cambiato
 * mentre era scelto non si conferma alla cieca un importo che nessuno ha visto. Quello che aprendolo farebbe comparire
 * un avviso (righe forse doppie, rapportini del giorno rimasti fuori) qui resta in bozza, col motivo.
 */
import { messaggioErrore } from "@/lib/messaggioErrore";
import { possibiliDuplicati } from "./controlliRighe";
import { confermaRendiconto, leggiRendiconto } from "./rendicontiGiornalieri";
import type { RendicontoAzienda } from "./rendicontiAzienda";

type Visto = Pick<RendicontoAzienda, "id" | "totale" | "righe">;
type Esito = { id: string; fatto: true } | { id: string; fatto: false; motivo: string };
type Traduci = (s: string, v?: Record<string, string | number>) => string;

export async function confermaScelto(visto: Visto, t: Traduci = (s) => s): Promise<Esito> {
  const id = visto.id, no = (motivo: string): Esito => ({ id, fatto: false, motivo });
  try {
    const { testata, righe } = await leggiRendiconto(id);
    if (testata.stato === "confermato") return { id, fatto: true };
    if (testata.stato !== "bozza") return no(t("È stato annullato."));
    if (Math.abs(testata.totale - visto.totale) > 0.004 || testata.righe !== visto.righe) return no(t("È cambiato mentre lo guardavi: aprilo e controllalo."));
    if (testata.righe === 0) return no(t("Non ha righe."));
    if (testata.senza_prezzo > 0) return no(t("{n} senza prezzo", { n: testata.senza_prezzo }));
    if (testata.rapportini_nuovi > 0) return no(`${t("Aggiungi le voci dei rapportini nuovi")} (${testata.rapportini_nuovi})`);
    const doppie = possibiliDuplicati(righe).size;
    if (doppie > 0) return no(`${t("Possibile duplicato")} (${doppie})`);
    await confermaRendiconto(id);
    return { id, fatto: true };
  } catch (e) {
    return no(messaggioErrore(e, t("Non confermato: riprova.")));
  }
}
