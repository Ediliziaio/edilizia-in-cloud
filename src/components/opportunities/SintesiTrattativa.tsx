import type { ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { inferOpportunityStatusFromStage } from "@/types/opportunities";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

type Fase = { id: string; name: string; auto_status?: string | null };
export type VoceSintesi = { chiave: string; icona: ReactNode; etichetta: string; testo: string; attenzione?: boolean; spenta?: boolean; apri: () => void };

interface Props {
  /** Già scritto in euro; null se chi guarda non può vederlo, vuoto se l'importo non c'è ancora. */
  valore: string | null;
  /** Porta al campo Valore; manca a chi non può modificare. */
  onImporto?: () => void;
  fasi: Fase[];
  faseId: string;
  stato: string;
  puoSpostare: boolean;
  /** Vinta e Persa cambiano lo stato: serve il permesso di modifica, non solo quello di spostare. */
  puoChiudere: boolean;
  puoRiaprire: boolean;
  onFase: (id: string) => void;
  onVinta: () => void;
  onPersa: () => void;
  onRiapri: () => void;
  voci: VoceSintesi[];
  telefono: boolean;
}

/** Oltre questo numero i nomi in fila non si leggono più: restano fase attuale, elenco e prossima. */
const FASI_IN_FILA = 5;

/** Le fasi che chiudono la trattativa stanno anche nei pulsanti Vinta e Persa, le altre sono il percorso numerato. */
export function dividiFasi(fasi: Fase[]) {
  const stato = (f: Fase) => inferOpportunityStatusFromStage(f, "open");
  return {
    percorso: fasi.filter((f) => stato(f) === "open"),
    vinte: fasi.filter((f) => stato(f) === "won"),
    perse: fasi.filter((f) => ["lost", "abandoned"].includes(stato(f))),
  };
}

/** Quanto vale, a che punto è, com'è andata l'ultima volta: si legge e si cambia senza cercare nel modulo. */
export function SintesiTrattativa({ valore, onImporto, fasi, faseId, stato, puoSpostare, puoChiudere, puoRiaprire, onFase, onVinta, onPersa, onRiapri, voci, telefono }: Props) {
  const t = useT();
  const { percorso, vinte, perse } = dividiFasi(fasi);
  const posizione = percorso.findIndex((f) => f.id === faseId);
  const aperta = stato === "open";
  const nomeFase = fasi.find((f) => f.id === faseId)?.name ?? "";
  const prossima = aperta && posizione >= 0 ? percorso[posizione + 1] : undefined;
  // Le tacche dicono a colpo d'occhio a che punto si è, anche con dieci o quindici fasi.
  const tacche = percorso.length > 1 && <div aria-hidden="true" className="flex min-w-0 flex-1 gap-1">
    {percorso.map((f, i) => <span key={f.id} className={cn("h-1 min-w-0 flex-1 rounded-full", i === posizione ? "bg-orange-500" : i < posizione || stato === "won" ? "bg-primary/40" : "bg-muted")} />)}
  </div>;

  const esito = (tipo: "vinta" | "persa", scelte: Fase[], diretto: () => void) => {
    const scelto = tipo === "vinta" ? stato === "won" : stato === "lost" || stato === "abandoned";
    const classe = cn("h-8 px-2.5 text-xs", tipo === "vinta"
      ? cn("text-emerald-700 dark:text-emerald-300", scelto && "border-emerald-300 bg-emerald-50 font-semibold dark:border-emerald-800 dark:bg-emerald-950/50")
      : cn("text-destructive dark:text-red-400", scelto && "border-red-300 bg-red-50 font-semibold dark:border-red-900 dark:bg-red-950/50"));
    const dentro = <>{tipo === "vinta" ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}{tipo === "vinta" ? t("Vinta") : t("Persa")}</>;
    // Più fasi di chiusura («Fuori zona», «Numero errato»…): si sceglie quale.
    if (puoSpostare && scelte.length > 1) return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" className={classe} disabled={!puoChiudere} aria-pressed={scelto}>{dentro}<ChevronDown className="h-3 w-3" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {scelte.map((f) => <DropdownMenuItem key={f.id} onClick={() => onFase(f.id)}>{f.name}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    );
    return <Button type="button" variant="outline" size="sm" className={classe} disabled={!puoChiudere || scelto} aria-pressed={scelto} onClick={diretto}>{dentro}</Button>;
  };

  const esiti = <div className="ml-auto flex shrink-0 items-center gap-1.5">
    {!aperta && puoRiaprire && <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={onRiapri}><RotateCcw className="h-3.5 w-3.5" />{t("Riapri")}</Button>}
    {esito("persa", perse, onPersa)}
    {esito("vinta", vinte, onVinta)}
  </div>;

  const cifra = valore === ""
    ? onImporto
      ? <Button type="button" variant="ghost" size="sm" className="-ml-2 h-8 shrink-0 px-2 text-xs text-primary" onClick={onImporto}><Plus className="h-3.5 w-3.5" />{t("Aggiungi importo")}</Button>
      : <span className="shrink-0 text-xs text-muted-foreground">{t("Nessun importo")}</span>
    : <span className={cn("shrink-0 font-bold tabular-nums leading-none text-[color:var(--blu)]", valore === null ? "text-sm" : "text-xl")}>
      <span className="sr-only">{t("Valore")} </span>{valore ?? t("Valore riservato")}
    </span>;

  const righe = voci.length > 0 && <div className={cn("text-xs", telefono ? "divide-y" : "flex flex-wrap gap-x-5 gap-y-1")}>
    {voci.map((v) => (
      <button key={v.chiave} type="button" onClick={v.apri}
        className={cn("tap-compact group/voce flex min-w-0 items-center gap-1.5 text-left", telefono && "w-full py-2")}>
        <span className="shrink-0 text-muted-foreground [&>svg]:h-3.5 [&>svg]:w-3.5">{v.icona}</span>
        <span className="shrink-0 text-muted-foreground">{v.etichetta}</span>
        <span className={cn("min-w-0 truncate group-hover/voce:underline", telefono && "ml-auto",
          v.attenzione ? "font-semibold text-orange-700 dark:text-orange-300" : v.spenta ? "text-muted-foreground" : "font-medium text-foreground")}>{v.testo}</span>
      </button>
    ))}
  </div>;

  if (telefono) return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">{cifra}{esiti}</div>
      <div className="space-y-1.5">
        <Select disabled={!puoSpostare} value={faseId} onValueChange={onFase}>
          <SelectTrigger aria-label={t("Fase")} className="h-10 !border !border-solid !border-input bg-background text-left text-sm font-medium"><SelectValue placeholder={t("Seleziona una fase")} /></SelectTrigger>
          <SelectContent>{fasi.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent>
        </Select>
        {tacche && <div className="flex items-center gap-2">{tacche}
          {posizione >= 0 && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{t("{n} di {totale}", { n: posizione + 1, totale: percorso.length })}</span>}
        </div>}
      </div>
      {righe}
    </div>
  );

  return (
    <div className="space-y-2">
      <div className={cn("flex gap-3", percorso.length > FASI_IN_FILA ? "items-start [&>span:first-child]:pt-1.5" : "items-center")}>
        {cifra}
        {percorso.length > FASI_IN_FILA ? <div role="group" aria-label={t("Fase")} className="min-w-0 flex-1 space-y-1.5">
          <div className="flex gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={!puoSpostare}
                  className="h-8 min-w-0 flex-1 justify-start gap-2 border-orange-200 bg-orange-50 px-2.5 text-xs text-orange-700 hover:bg-orange-100 hover:text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300">
                  {posizione >= 0 && <span className="shrink-0 font-normal tabular-nums">{t("Fase {n} di {totale}", { n: posizione + 1, totale: percorso.length })}</span>}
                  <span className="min-w-0 truncate font-semibold">{nomeFase}</span>
                  <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-[60vh] min-w-[240px] overflow-y-auto">
                {/* Tutte le fasi, nell'ordine della bacheca: senza quelle di chiusura «Non lavorabile» sembrava sparita. */}
                {fasi.map((f) => {
                  const n = percorso.findIndex((p) => p.id === f.id);
                  const vinta = vinte.some((v) => v.id === f.id);
                  return <DropdownMenuItem key={f.id} disabled={n < 0 && !puoChiudere} aria-current={f.id === faseId ? "step" : undefined} className={cn("gap-2", f.id === faseId && "font-semibold text-orange-700 dark:text-orange-300")}
                    onClick={() => { if (f.id !== faseId) onFase(f.id); }}>
                    <span className="flex w-5 shrink-0 justify-end text-xs tabular-nums text-muted-foreground">
                      {n >= 0 ? n + 1 : vinta ? <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600" /> : <X aria-hidden="true" className="h-3.5 w-3.5 text-destructive" />}
                    </span>{f.name}
                  </DropdownMenuItem>;
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            {prossima && <Button type="button" variant="outline" size="sm" disabled={!puoSpostare} title={t("Passa a {fase}", { fase: prossima.name })} aria-label={t("Passa a {fase}", { fase: prossima.name })}
              className="h-8 max-w-[40%] px-2.5 text-xs" onClick={() => onFase(prossima.id)}><span className="truncate">{prossima.name}</span><ArrowRight className="h-3.5 w-3.5 shrink-0" /></Button>}
          </div>
          <div className="flex">{tacche}</div>
        </div> : <div role="group" aria-label={t("Fase")} className="flex min-w-0 flex-1 gap-1">
          {percorso.map((f, i) => {
            const qui = f.id === faseId;
            return <button key={f.id} type="button" title={f.name} disabled={!puoSpostare} aria-current={qui ? "step" : undefined}
              onClick={() => { if (!qui) onFase(f.id); }}
              className={cn("tap-compact h-8 min-w-0 flex-1 truncate rounded-md border px-2 text-xs transition-colors",
                qui ? "border-orange-200 bg-orange-50 font-semibold text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                  : i < posizione || stato === "won" ? "border-transparent bg-primary/10 text-primary" : "border-transparent bg-muted text-muted-foreground",
                puoSpostare ? "hover:border-orange-200" : "cursor-default")}>{f.name}</button>;
          })}
        </div>}
        {esiti}
      </div>
      {righe}
    </div>
  );
}
