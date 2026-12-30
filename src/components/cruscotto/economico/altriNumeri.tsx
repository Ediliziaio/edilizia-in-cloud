/**
 * I numeri dell'Economico che non stanno in «In sintesi» ma si possono mettere in una dashboard
 * (23/12/2026): i soldi dei prossimi trenta giorni, dal Previsionale come la tabella «Soldi in
 * arrivo e in uscita», e il fatturato del mese dal registro delle fatture.
 */
import { ArrowDownToLine, ArrowUpFromLine, FileText, Hourglass, Landmark } from "lucide-react";
import { TreImporti } from "@/components/cruscotto/TreImporti";
import { NumeroChiave } from "@/components/dashboard/PezziCruscotti";
import type { Traduttore } from "@/lib/campo/lingua/traduttore";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import type { ColonnaSoldi } from "@/lib/cruscotto/soldiInArrivo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";

export function altriNumeri({ t, colonne, attesa, nonLette, url, fatture }: {
  t: Traduttore;
  /** `false` = chi guarda non può vedere i soldi; `null` = non ancora arrivate. */
  colonne: readonly ColonnaSoldi[] | null | false;
  attesa: boolean;
  nonLette: boolean;
  /** Il Previsionale, se lo può aprire. */
  url?: string;
  /** Le fatture emesse questo mese: `false` se l'azienda non fattura da qui o chi guarda non le vede. */
  fatture: { importo: number; iva?: number | null; totale?: number | null; quante: number; attesa: boolean; errore: boolean } | false;
}) {
  const nonLetto = { valore: "—", nota: t("dato non disponibile") };
  const riservato = { valore: "—", nota: t("Importi non visibili con i tuoi permessi") };
  const trenta = colonne ? colonne.find((c) => c.id === "30") : undefined;
  const scadute = colonne ? colonne.find((c) => c.id === "scaduto") : undefined;
  const conSoldi = colonne !== false;
  const senzaScaduto = t("senza lo scaduto");

  return {
    "entrate-30": conSoldi && (
      <NumeroChiave
        icona={ArrowDownToLine} tinta={TINTA_DI.soldi} nome={t("Da incassare entro 30 giorni")} attesa={attesa} to={url}
        {...(nonLette || !trenta ? nonLetto : trenta.entrate === null ? riservato : { valore: formatEuroRiquadro(trenta.entrate), nota: senzaScaduto })}
      />
    ),
    "uscite-30": conSoldi && (
      <NumeroChiave
        icona={ArrowUpFromLine} tinta={TINTA_DI.uscite} nome={t("Da pagare entro 30 giorni")} attesa={attesa} to={url}
        {...(nonLette || !trenta ? nonLetto : { valore: formatEuroRiquadro(trenta.uscite), nota: senzaScaduto })}
      />
    ),
    "saldo-30": conSoldi && (
      <NumeroChiave
        icona={Landmark} tinta={TINTA_DI.acquisito} nome={t("Saldo previsto a 30 giorni")} attesa={attesa} to={url}
        {...(nonLette || !trenta ? nonLetto : trenta.entrate === null ? riservato : trenta.saldo === null
          ? { valore: "—", nota: t("Serve il saldo del conto in banca") }
          : { valore: formatEuroRiquadro(trenta.saldo), nota: t("in banca"), tono: trenta.saldo < 0 ? "male" as const : "neutro" as const })}
      />
    ),
    "uscite-scadute": conSoldi && (
      <NumeroChiave
        icona={Hourglass} tinta={TINTA_DI.scaduto} nome={t("Pagamenti scaduti")} attesa={attesa} to={url}
        {...(nonLette || !scadute ? nonLetto : { valore: formatEuroRiquadro(scadute.uscite), nota: t("A oggi"), tono: "male" as const })}
      />
    ),
    fatturato: fatture && (
      <NumeroChiave
        icona={FileText} tinta={TINTA_DI.acquisito} nome={t("Fatturato del mese")} attesa={fatture.attesa} to="/azienda/documenti"
        {...(fatture.errore ? nonLetto : {
          valore: formatEuroRiquadro(fatture.importo),
          nota: <>
            <span className="block">{`${t(fatture.quante === 1 ? "{n} fattura" : "{n} fatture", { n: fatture.quante })} · ${t("IVA esclusa")}`}</span>
            <TreImporti imponibile={fatture.importo} iva={fatture.iva ?? null} totale={fatture.totale ?? null} />
          </>,
        })}
      />
    ),
  };
}
