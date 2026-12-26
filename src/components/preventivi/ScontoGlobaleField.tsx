/**
 * ScontoGlobaleField — il campo "Sconto globale" dei preventivatori verticali,
 * con le regole di scontistica aziendale applicate davvero.
 *
 * Prima le regole di `/azienda/impostazioni/scontistica` valevano in due
 * verticali su dieci (serramenti e fotovoltaico). Negli altri otto — Bagni,
 * Tetti, Elettrico, Termoidraulico, Pavimenti, Piscine, Climatizzazione,
 * Ristrutturazione — il campo era un numero libero: si poteva scrivere 60% e
 * il preventivo usciva così. Un limite che vale in due posti su dieci non è un
 * limite, è un suggerimento.
 *
 * Comportamento oltre il massimo consentito: NON si scrive il valore e non lo
 * si riporta di nascosto al massimo (sarebbe un numero plausibile mai chiesto).
 * Si dice che è oltre il limite e si offre di portarlo al massimo con un clic.
 * Chi ha il permesso di approvare sconti non viene bloccato: vede solo il limite.
 *
 * Il vincolo vero deve stare anche sul database (C3): finché non c'è, questo
 * controllo copre l'interfaccia ma non una scrittura fatta per altra via.
 */
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Info, Tag } from "lucide-react";
import { useDiscountRules } from "@/hooks/useDiscountRules";
import { ScontoRapido } from "@/components/preventivi/ScontoRapido";
import { evaluateDiscountRules, classifyDiscount } from "@/lib/serramenti/discountRules";
import { usePermissions } from "@/hooks/usePermissions";
import { useApprovaScontiAuthorization } from "@/hooks/useApprovaScontiAuthorization";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  /** id dell'input, per l'etichetta (resta quello già usato dal verticale). */
  id: string;
  /** Sconto globale corrente, in percentuale. */
  value: number;
  /** Chiamata solo con un valore ammesso. */
  onCommit: (value: number) => void;
  /**
   * Imponibile PRIMA dello sconto globale: è l'importo su cui le regole
   * ragionano (fascia importo), lo stesso che usa il preventivatore serramenti.
   */
  imponibileLordo: number;
  /** Verticale, per le regole legate a un `tipo_lavoro` specifico. */
  tipoLavoro: string;
  /** Sotto il campo i tasti «Nessuno / 5% / 10%» e «Arriva a €»: oltre il massimo consentito si spengono. */
  conScontoRapido?: boolean;
  /** L'aliquota IVA in vigore: senza, «Arriva a €» non c'è e restano i soli tasti. */
  ivaPct?: number;
}

/** Stessa coercizione dei PctField dei verticali: vuoto → 0, clamp [0,100]. */
function toPct(raw: string): number {
  const t = raw.trim();
  if (t === "") return 0;
  const v = Number(t.replace(",", "."));
  if (!Number.isFinite(v)) return 0;
  return Math.min(100, Math.max(0, v));
}

export function ScontoGlobaleField({ id, value, onCommit, imponibileLordo, tipoLavoro, conScontoRapido = false, ivaPct }: Props) {
  const t = useT();
  const { data: regole = [] } = useDiscountRules();
  const { canApproveDiscounts: approvaNativo } = usePermissions();
  // I «nega» dell'Approvazione sconti: oltre soglia (.1) e nei limiti (.2).
  const sconti = useApprovaScontiAuthorization();
  const canApproveDiscounts = approvaNativo && sconti.approva;

  const esito = evaluateDiscountRules(regole, {
    importo: imponibileLordo,
    tipoLavoro,
  });

  // Bozza locale: serve perché un valore oltre il limite si vede scritto ma non
  // viene propagato al preventivo finché non rientra.
  const [bozza, setBozza] = useState<number | null>(null);
  const valoreBozza = bozza ?? value;
  // Testo digitato, finché si scrive: senza, il punto/virgola decimale appena
  // battuto spariva subito (il campo mostra il numero già arrotondato) e la cifra
  // dopo si attaccava a quella prima — "10,5" diventava "105" invece di restare 10,5.
  const [testo, setTesto] = useState<string | null>(null);
  const mostrato = testo ?? (Number.isFinite(valoreBozza) ? String(Math.round(valoreBozza * 100) / 100) : "0");
  const verdetto = classifyDiscount(valoreBozza, esito);
  const bloccato = verdetto === "blocked" && !canApproveDiscounts;
  const daApprovare = verdetto === "approve" && !canApproveDiscounts;

  const scrivi = (raw: string) => {
    if (!sconti.imposta) return;
    setTesto(raw);
    const v = toPct(raw);
    if (classifyDiscount(v, esito) === "blocked" && !canApproveDiscounts) {
      setBozza(v); // resta a schermo con l'avviso, ma non entra nel preventivo
      return;
    }
    setBozza(null);
    onCommit(v);
  };

  const portaAlMassimo = () => {
    setBozza(null);
    setTesto(null);
    onCommit(esito.scontoMaxPct);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className="flex items-center gap-1 text-xs">
          {t("Sconto globale")}
        </Label>
        <span className="flex items-center gap-1 text-[10px] tabular-nums text-muted-foreground">
          <Tag className="h-3 w-3" />
          {canApproveDiscounts ? t("Soglia ordinaria") : t("max")} {esito.scontoMaxPct.toFixed(1)}%
          {esito.approvaOltrePct != null && <> · {t("ok fino a {pct}%", { pct: esito.approvaOltrePct.toFixed(1) })}</>}
        </span>
      </div>

      <div className="relative">
        <Input
          id={id}
          // Testo, non number: un <input type="number"> cancella da solo un valore
          // a metà come "10." (non è un numero valido per il browser) prima ancora
          // che il nostro codice lo veda — qui la cifra dopo il punto si perdeva sempre.
          type="text"
          inputMode="decimal"
          value={mostrato}
          onChange={(e) => scrivi(e.target.value)}
          disabled={!sconti.imposta}
          onBlur={() => setTesto(null)}
          aria-invalid={bloccato}
          className={`h-9 pr-7 text-sm tabular-nums ${bloccato ? "border-destructive focus-visible:ring-destructive" : ""}`}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          %
        </span>
      </div>

      {canApproveDiscounts && <p className="text-xs text-muted-foreground">{t("Puoi superare questa soglia perché hai il permesso di approvare gli sconti.")}</p>}

      {conScontoRapido && sconti.imposta && (
        <ScontoRapido
          className="pt-1"
          valorePct={valoreBozza}
          // Chi può approvare sconti non ha un tetto: vede solo il limite (come nel campo).
          massimoPct={canApproveDiscounts ? null : esito.scontoMaxPct}
          imponibileLordo={imponibileLordo}
          ivaPct={ivaPct}
          onApplica={({ pct }) => {
            setBozza(null);
            onCommit(pct);
          }}
        />
      )}

      {bloccato && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] leading-4 text-destructive">
          <span className="flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            {t("Oltre il massimo consentito: non applicato al preventivo.")}
          </span>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 text-[10px] underline"
            onClick={portaAlMassimo}
          >
            {t("Porta a {pct}%", { pct: esito.scontoMaxPct.toFixed(1) })}
          </Button>
        </div>
      )}

      {!bloccato && daApprovare && (
        <p className="flex items-start gap-1 text-[10px] leading-4 text-amber-700">
          <Info className="mt-px h-3 w-3 shrink-0" />
          {t("Sopra {pct}%: richiede l'approvazione del titolare.", { pct: esito.approvaOltrePct?.toFixed(1) ?? "" })}
        </p>
      )}

      {/* Telefono no: è una nota per chi configura, non per chi fa il preventivo. */}
      {!bloccato && !daApprovare && esito.isFallback && (
        <p className="text-[10px] leading-4 text-muted-foreground max-sm:hidden">
          {t("Nessuna regola di scontistica configurata: vale il massimo predefinito.")}
        </p>
      )}
    </div>
  );
}
