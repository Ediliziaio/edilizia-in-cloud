import { useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronDown, ChevronUp, Loader2, Settings2 } from "lucide-react";
import type { CartellaDocumenti } from "@/lib/commesse/documentiCommessa";
import { Button } from "@/components/ui/button";
import { CartellaVetro, CartellaVetroMini, FilaCartelle } from "@/components/ui/cartella-vetro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export const TUTTI_DOCUMENTI = "__tutti";
export const SENZA_CARTELLA = "__senza";

interface Props {
  cartelle: CartellaDocumenti[];
  conteggi: Record<string, number>;
  totale: number;
  senzaCartella: number;
  mancanti?: string[];
  loading?: boolean;
  selezione: string;
  onSelect: (id: string) => void;
  puoGestireCartelle?: boolean;
  sopraCartella?: string | null;
  onDragOverCartella?: (event: DragEvent, id: string) => void;
  onDropCartella?: (event: DragEvent, folderId: string | null) => void;
  /** In fila, come cartelle di vetro, invece che in colonna. */
  compact?: boolean;
}

/** La stessa navigazione in creazione e nella commessa salvata: nessuna lista locale di cartelle. */
export function DocumentFoldersNavigation({ cartelle, conteggi, totale, senzaCartella, mancanti = [], loading, selezione, onSelect, puoGestireCartelle, sopraCartella, onDragOverCartella, onDropCartella, compact = false }: Props) {
  const t = useT();
  const [mostraVuote, setMostraVuote] = useState(false);
  const available = cartelle.filter(c => !c.archiviata_at || (conteggi[c.id] ?? 0) > 0 || selezione === c.id);
  const mostraSenzaCartella = senzaCartella > 0 || selezione === SENZA_CARTELLA;
  const used = available.filter(c => (conteggi[c.id] ?? 0) > 0 || mancanti.includes(c.id) || selezione === c.id);
  const empty = available.filter(c => !used.some(u => u.id === c.id));
  const trascinamento = (id: string, dropId?: string | null) => dropId !== undefined && onDropCartella ? {
    onDragOver: (event: DragEvent) => { event.preventDefault(); event.stopPropagation(); onDragOverCartella?.(event, id); },
    onDrop: (event: DragEvent) => { event.preventDefault(); event.stopPropagation(); onDropCartella(event, dropId); },
  } : {};
  const nomeDi = (c: CartellaDocumenti) => `${c.nome}${c.archiviata_at ? ` · ${t("archiviata")}` : ""}`;
  const caricamento = loading && <span role="status" className="m-2 inline-flex items-center gap-2 text-xs text-muted-foreground"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />{t("Caricamento cartelle…")}</span>;

  if (compact) {
    const cartella = (id: string, nome: string, count: number, dropId?: string | null) => <CartellaVetro
      key={id} nome={nome} documenti={count} attiva={selezione === id} sopra={sopraCartella === id} raccolta={id === TUTTI_DOCUMENTI}
      avviso={mancanti.includes(id) ? t("Cartella obbligatoria vuota") : undefined}
      etichetta={t("{nome}: {n} documenti", { nome, n: count })}
      onClick={() => onSelect(id)} {...trascinamento(id, dropId)} />;
    const inFila = (c: CartellaDocumenti) => cartella(c.id, nomeDi(c), conteggi[c.id] ?? 0, c.archiviata_at ? undefined : c.id);
    return <nav aria-label={t("Categorie dei documenti")} style={{ minHeight: 0 }} className="min-w-0">
      <FilaCartelle>
        {cartella(TUTTI_DOCUMENTI, t("Tutti i documenti"), totale)}
        {caricamento}
        {used.map(inFila)}
        {mostraSenzaCartella && cartella(SENZA_CARTELLA, t("Senza cartella"), senzaCartella, null)}
        {mostraVuote && empty.map(inFila)}
        {(empty.length > 0 || puoGestireCartelle) && <div className="flex shrink-0 flex-col items-start gap-1 pb-1">
          {empty.length > 0 && <Button type="button" variant="ghost" size="sm" aria-expanded={mostraVuote} className="h-8 gap-1.5 px-2 text-xs text-muted-foreground max-sm:h-11" onClick={() => setMostraVuote(!mostraVuote)}>
            {mostraVuote ? <><ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />{t("Mostra meno")}</> : <><ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />{t("Mostra altre {n}", { n: empty.length })}</>}
          </Button>}
          {puoGestireCartelle && <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground max-sm:h-11">
            <Link to="/azienda/impostazioni/cartelle-documenti"><Settings2 className="h-3.5 w-3.5" aria-hidden="true" />{t("Gestisci cartelle")}</Link>
          </Button>}
        </div>}
      </FilaCartelle>
    </nav>;
  }

  const voce = (id: string, nome: string, count: number, dropId?: string | null) => {
    const active = selezione === id;
    return (
      <button
        key={id}
        type="button"
        aria-label={t("{nome}: {n} documenti", { nome, n: count })}
        aria-current={active ? "true" : undefined}
        onClick={() => onSelect(id)}
        {...trascinamento(id, dropId)}
        className={[
          "tap-compact flex h-10 min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-2 py-1 text-left text-sm transition-colors md:h-auto md:w-full md:shrink md:whitespace-normal md:border-0",
          active ? "border-orange-200 bg-orange-50 font-medium text-orange-700" : "text-foreground hover:bg-muted",
          sopraCartella === id ? "bg-primary/5 ring-2 ring-primary/50" : "",
        ].join(" ")}
      >
        <CartellaVetroMini nome={nome} documenti={count} attiva={active || sopraCartella === id} />
        <span className={`min-w-0 flex-1 md:break-words ${!count && !active ? "text-muted-foreground" : ""}`}>{nome}</span>
        {mancanti.includes(id) && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-label={t("Cartella obbligatoria vuota")} />}
        <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
      </button>
    );
  };
  return (
    <nav aria-label={t("Cartelle documenti")} style={{minHeight: 0}} className="min-w-0">
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 md:flex-col md:gap-0.5 md:pb-0">
        {voce(TUTTI_DOCUMENTI, t("Tutti"), totale)}
        {caricamento}
        {available.map((c) => voce(c.id, nomeDi(c), conteggi[c.id] ?? 0, c.archiviata_at ? undefined : c.id))}
        {mostraSenzaCartella && voce(SENZA_CARTELLA, t("Senza cartella"), senzaCartella, null)}
      </div>
      {puoGestireCartelle && <Link to="/azienda/impostazioni/cartelle-documenti" className="mt-2 hidden items-center gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground md:inline-flex"><Settings2 aria-hidden="true" className="h-3.5 w-3.5" />{t("Gestisci cartelle")}</Link>}
    </nav>
  );
}
