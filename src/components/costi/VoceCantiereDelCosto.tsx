/**
 * La colonna «Voce di cantiere» di un costo: a quale voce del conto economico della commessa
 * va (materiali, noleggi, struttura…), decisa dal suo conto di costo con le scelte dell'azienda.
 *
 * Fatta per stare accanto al «Conto di costo» in ogni elenco di costi (scheda Costi della
 * commessa, dettaglio di una voce). Un costo diviso su più conti può cadere in più voci: si
 * mostra la prima e «+N», il dettaglio nel titolo.
 *
 * Uso: <VoceCantiereDelCosto costo={c} tipoFornitore={c.suppliers?.tipo} importo={quota} />
 * Le scelte dell'azienda le legge da sé (una sola lettura condivisa, staleTime 5 minuti); chi
 * mostra molte righe può passare `mappa` per non dipendere dall'hook.
 */
import { useVociCantiereAzienda } from "@/hooks/useVociCantiereAzienda";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { vociDelCosto, ETICHETTA_VOCE_BREVE, type CostoPerVoce, type MappaContoVoce } from "@/lib/orders/vociCantierePerConto";
import { SENZA_CONTO, type ContoUscita } from "@/lib/orders/contoCostoUscita";

export interface VoceCantiereDelCostoProps {
  costo: CostoPerVoce;
  tipoFornitore?: string | null;
  /** La parte del costo che si sta mostrando (quota della commessa); senza, l'intero. */
  importo?: number;
  /** Le scelte dell'azienda già lette: se manca, le legge il componente. */
  mappa?: MappaContoVoce | null;
  className?: string;
}

export function VoceCantiereDelCosto({ costo, tipoFornitore, importo, mappa, className }: VoceCantiereDelCostoProps) {
  const t = useT();
  const azienda = useVociCantiereAzienda();
  const voci = vociDelCosto(costo, { mappa: mappa ?? azienda.mappa, tipoFornitore, importo });
  if (voci.length === 0) return <span className="text-muted-foreground">—</span>;
  const prima = voci[0];
  const daClassificare = prima.voce === "da_classificare";
  const titolo = voci.map((v) => `${t(ETICHETTA_VOCE_BREVE[v.voce])} ${formatCurrency(v.importo)}`).join(" · ");
  return (
    <span
      title={titolo}
      className={cn(
        "inline-block max-w-full truncate rounded px-1.5 py-0.5 align-middle text-xs",
        daClassificare ? "bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300" : "bg-slate-100 text-slate-700",
        className,
      )}
    >
      {t(ETICHETTA_VOCE_BREVE[prima.voce])}{voci.length > 1 ? ` +${voci.length - 1}` : ""}
    </span>
  );
}

/**
 * La stessa colonna per le tabelle della scheda Costi, che hanno già il conto della riga
 * (`ContoUscita`: fattura, uscita, subappalto) e non il costo: le parti del conto diventano le
 * parti del costo, così la voce è quella del conto economico della commessa.
 */
export function costoDaConto(conto: ContoUscita): CostoPerVoce {
  const parti = conto.parti.map((p) => ({ categoria: p.conto === SENZA_CONTO ? null : p.conto, importo: p.importo }));
  const amount = parti.reduce((s, p) => s + p.importo, 0);
  return parti.length > 1
    ? { category: parti[0].categoria, amount, ripartizione_categorie: parti }
    : { category: parti[0]?.categoria ?? null, amount };
}

export function VoceCantiereDelConto({ conto, tipoFornitore, className }: { conto: ContoUscita | null | undefined; tipoFornitore?: string | null; className?: string }) {
  if (!conto || conto.parti.length === 0) return <span className="text-muted-foreground">—</span>;
  return <VoceCantiereDelCosto costo={costoDaConto(conto)} tipoFornitore={tipoFornitore} className={className} />;
}
