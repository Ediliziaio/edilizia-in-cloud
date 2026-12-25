import type { ReactNode } from "react";
import { CheckCircle2, ClipboardList, FileText, PackageCheck, Plus, Receipt } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { quantitaFornitura, type ContabilitaOda, type RigaOdaConsegna } from "@/lib/orders/odaContabilita";
import { progressoOrdine } from "@/lib/ddt/controlloOrdini";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Stato della lettura di fatture e costi: finché non è «pronto» non si scrive nessuna cifra. */
export type FatturatoOrdine =
  | { lettura: "caricamento" | "errore" | "verifica" }
  | { lettura: "pronto"; conto: Pick<ContabilitaOda, "stato" | "residuo" | "eccedenza"> };

interface Collegamento {
  /** Testo del collegamento; senza `apri` è una frase che dice cosa manca. */
  testo: string;
  apri?: () => void;
  /** Il documento non c'è (o non è stato letto) e il clic serve ad aggiungerlo o a riprovare. */
  aggiungi?: boolean;
}

function Dato({ etichetta, valore, nota, tono, children }: {
  etichetta: string; valore: ReactNode; nota?: string; tono?: "attenzione" | "fatto"; children?: ReactNode;
}) {
  return <div className="min-w-0 px-3 py-2 sm:px-4">
    <dt className="text-xs text-muted-foreground">{etichetta}</dt>
    <dd>
      <span title={typeof valore === "string" ? valore : undefined} className={cn("block truncate text-base font-semibold leading-6 tabular-nums text-[color:var(--blu)]",
        tono === "attenzione" && "text-orange-700 dark:text-orange-300", tono === "fatto" && "text-emerald-700 dark:text-emerald-300")}>{valore}</span>
      {children}
      {nota && <span className="block truncate text-xs text-muted-foreground" title={nota}>{nota}</span>}
    </dd>
  </div>;
}

/**
 * L'ordine in una fascia: quanto si è ordinato, quanto è arrivato, cosa manca, quanto resta da
 * fatturare; sotto, i documenti collegati a un clic. Prima il ricevuto era scritto in quattro
 * riquadri diversi e i documenti in tre (25/12/2026).
 */
export function OrdineInBreve({ righe, caricamentoRighe, seguito, totale, importoDaConfermare, fatturato, richiesta, originale, bolle, fatture }: {
  righe: RigaOdaConsegna[];
  caricamentoRighe: boolean;
  /** Ordine partito e non annullato: solo allora arrivi e fatture hanno senso. */
  seguito: boolean;
  /** Totale IVA compresa; assente per chi non vede i prezzi. */
  totale?: number;
  importoDaConfermare?: boolean;
  /** Assente per chi non vede i costi. */
  fatturato?: FatturatoOrdine;
  richiesta?: Collegamento;
  originale?: Collegamento;
  bolle: Collegamento;
  fatture?: Collegamento;
}) {
  const t = useT();
  const numero = (n: number) => new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 4 }).format(n);
  const quantita = quantitaFornitura(righe);
  const avanzamento = progressoOrdine(righe.map(r => ({ quantity: Number(r.quantity), quantity_received: r.quantity_received == null ? null : Number(r.quantity_received) })));
  const mancano = quantita.unita.filter(q => q.residue > 0).map(q => `${numero(q.residue)} ${q.um}`).join(" · ");
  const articoli = t(righe.length === 1 ? "{n} articolo" : "{n} articoli", { n: righe.length });
  const conto = fatturato?.lettura === "pronto" ? fatturato.conto : null;
  const documenti = [
    { nome: t("Richiesta d’offerta"), icona: ClipboardList, voce: richiesta },
    { nome: t("Documento del fornitore"), icona: FileText, voce: originale },
    { nome: t("Bolle"), icona: PackageCheck, voce: bolle },
    { nome: t("Fatture"), icona: Receipt, voce: fatture },
  ];
  // In bozza il totale è già sotto la tabella e non c'è ancora niente da seguire: restano i documenti.
  const conNumeri = seguito && righe.length > 0;

  return <section id="fornitura-oda" tabIndex={-1} aria-label={t("Ordine in breve")} className="scroll-mt-4 overflow-hidden rounded-xl border bg-card">
    {caricamentoRighe && seguito ? <p role="status" className="px-4 py-3 text-sm text-muted-foreground">{t("Caricamento quantità…")}</p>
      : conNumeri && <dl className={cn("grid grid-cols-2 max-sm:[&>*:nth-child(n+3)]:border-t sm:divide-x", fatturato ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
        <Dato etichetta={t("Ordinato")} valore={totale == null ? articoli : importoDaConfermare ? t("Da confermare") : formatCurrency(totale)}
          nota={totale == null ? undefined : `${articoli} · ${t("IVA compresa")}`} />
          <Dato etichetta={t("Arrivato")} valore={`${avanzamento.percentuale}%`} tono={quantita.completa ? "fatto" : undefined}
            nota={t(avanzamento.totali === 1 ? "{complete} di {totali} articolo completo" : "{complete} di {totali} articoli completi", { complete: avanzamento.complete, totali: avanzamento.totali })} />
          <Dato etichetta={t("Manca")} valore={mancano || t("Niente")} tono={mancano ? "attenzione" : "fatto"}
            nota={mancano ? t("da ricevere") : t("è arrivato tutto")} />
          {fatturato && <Dato etichetta={t("Da fatturare")}
            tono={conto?.stato === "combacia" ? "fatto" : conto?.stato === "eccede" || fatturato.lettura === "verifica" ? "attenzione" : undefined}
            valore={fatturato.lettura === "caricamento" ? t("Caricamento…") : fatturato.lettura === "errore" ? t("Lettura non disponibile") : fatturato.lettura === "verifica" ? t("Da verificare")
              : conto!.stato === "combacia" ? t("Niente") : conto!.stato === "eccede" ? `+${formatCurrency(conto!.eccedenza)}`
              : conto!.stato === "parziale" ? formatCurrency(conto!.residuo) : totale == null || importoDaConfermare ? t("Tutto") : formatCurrency(totale)}
            nota={!conto ? undefined : conto.stato === "combacia" ? t("fatture e ordine combaciano") : conto.stato === "eccede" ? t("fatturato in più dell’ordine")
              : conto.stato === "parziale" ? t("resta da fatturare") : t("nessuna fattura arrivata")} />}
      </dl>}
    <ul aria-label={t("Documenti collegati")} className={cn("flex flex-wrap gap-x-5 gap-y-1 bg-muted/30 px-3 py-2 text-xs sm:px-4", conNumeri && "border-t")}>
      {documenti.map(({ nome, icona: Icona, voce }) => voce && <li key={nome} className="flex min-h-7 min-w-0 items-center gap-1.5 max-sm:w-full">
        <Icona className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="shrink-0 text-muted-foreground">{nome}</span>
        {voce.apri
          ? <button type="button" onClick={voce.apri} className="inline-flex min-w-0 items-center gap-1 font-semibold text-primary hover:underline">
              {voce.aggiungi && <Plus className="size-3 shrink-0" aria-hidden="true" />}<span className="truncate">{voce.testo}</span>
            </button>
          : <span className="truncate">{voce.testo}</span>}
        {nome === t("Bolle") && seguito && quantita.completa && voce.apri && !voce.aggiungi && <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />}
      </li>)}
    </ul>
  </section>;
}
