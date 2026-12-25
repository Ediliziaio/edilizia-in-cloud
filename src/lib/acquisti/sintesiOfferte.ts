import type { RfqSupplier } from "@/hooks/useSupplierRfqs";
import type { confrontoOfferta, coperturaOfferta } from "@/lib/acquisti/confronto";
import { formatCurrency } from "@/lib/formatters";
import type { useT } from "@/lib/campo/lingua/LinguaCampo";

type Offerta = Pick<RfqSupplier, "id" | "status" | "giorni_consegna" | "aggancio_da_confermare" | "trasporto_tipo">;
type Confronti = Record<string, ReturnType<typeof confrontoOfferta>>;
type Traduci = ReturnType<typeof useT>;

/** Prima le offerte confrontabili, dal prezzo più basso (o dalla consegna più rapida); in fondo chi non ha risposto. */
export function ordinaOfferte<T extends Offerta>(fornitori: T[], confronti: Confronti, rapida: boolean): T[] {
  const costo = (id: string) => confronti[id].totale ?? Infinity;
  return [...fornitori].sort((a, b) => {
    const risposta = Number(b.status === "risposta") - Number(a.status === "risposta");
    if (risposta) return risposta;
    if (a.status !== "risposta") return 0;
    const priorita = Number(confronti[b.id].confrontabile) - Number(confronti[a.id].confrontabile);
    const giorni = (a.giorni_consegna ?? Infinity) - (b.giorni_consegna ?? Infinity);
    const prezzo = costo(a.id) - costo(b.id);
    return priorita || (rapida ? giorni || prezzo : prezzo || giorni) || 0;
  });
}

/** Come sta l'offerta rispetto alle altre: minimo, quanto in più, oppure perché non si può ancora confrontare. */
export function esitoOfferta(f: Offerta, confronti: Confronti, copertura: ReturnType<typeof coperturaOfferta>, voci: number, t: Traduci) {
  const c = confronti[f.id];
  const valide = Object.values(confronti).filter((x) => x.confrontabile);
  const minimo = Math.min(...valide.map((x) => x.totale!));
  const note = [
    f.aggancio_da_confermare && t("Verifica abbinamento"),
    c.scaduta && t("Offerta scaduta"),
    !c.completa && t("{n} di {tot} voci quotate", { n: copertura.righeCoperte, tot: voci }),
    !c.trasportoNoto && t("Trasporto da definire"),
    !c.coerente && t("Controlla il totale"),
    c.totale != null && c.totale <= 0 && t("Importo da verificare"),
    !copertura.daRighe && c.totale != null && t("Solo totale documento"),
    f.trasporto_tipo === "ritiro" && t("Ritiro a tuo carico"),
  ].filter((n): n is string => !!n);
  if (!c.confrontabile) return { tono: "attenzione" as const, testo: t("Da verificare"), note };
  if (valide.length === 1) return { tono: "neutro" as const, testo: t("Confrontabile"), note };
  return c.totale === minimo
    ? { tono: "minimo" as const, testo: t("Prezzo minimo"), note }
    : { tono: "neutro" as const, testo: "+" + formatCurrency(c.totale! - minimo), note };
}
