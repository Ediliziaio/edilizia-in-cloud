import type { ReactNode } from "react";
import { Check, ChevronDown, CircleDot, Loader2, RotateCcw, ThumbsDown, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { NOME_VINTA } from "@/lib/preventivi/contrattoFirmato";
import { fasi, situazioneCommerciale, type Fase } from "@/lib/preventivi/faseCommerciale";
import type { UnifiedStato } from "@/lib/preventivi/statoUnificato";
import { cn } from "@/lib/utils";

const PALLINO: Record<string, string> = {
  bozza: "bg-slate-400", pronto: "bg-sky-500", inviato: "bg-blue-500", trattativa: "bg-violet-500",
  attesa: "bg-amber-500", vinto: "bg-emerald-500", perso: "bg-rose-500",
};

type Props = {
  stato: UnifiedStato;
  /** Solo per un vinto: firmato nel sistema oppure no. Assente = non si sa ancora. */
  firmaDigitale?: boolean;
  /** Lo stato del documento del cliente: decide la fase «automatica». */
  statoDocumento: string;
  fase?: Fase;
  occupato?: boolean;
  caricamento?: boolean;
  /** Assente = la fase non si può cambiare. */
  onFase?: (fase: Fase) => void;
  onVinto?: () => void;
  nomeVinto?: string;
  onPerso?: () => void;
  onRiapri?: () => void;
  /** Perché un preventivo chiuso non si riapre da qui, o perché l'esito non si può segnare. */
  nota?: string;
  /** Altre mosse del documento, sotto l'esito. */
  altre?: { chiave: string; nome: string; icona?: ReactNode; onSelect: () => void }[];
  className?: string;
};

/**
 * Il menu dello stato, uno solo per la testata dei preventivatori e per il popup dell'elenco (22/12/2026):
 * fase della trattativa coi colori, esito, riapri. Non salva niente: chi lo usa decide cosa succede.
 */
export function MenuStatoCommerciale({ stato, firmaDigitale, statoDocumento, fase, occupato, caricamento, onFase, onVinto, nomeVinto, onPerso, onRiapri, nota, altre = [], className }: Props) {
  const t = useT();
  const aperto = stato === "bozza" || stato === "in_corso";
  const automatico = situazioneCommerciale(statoDocumento);
  const faseVista: Fase = (fase === "pronto" || fase === "inviato") && automatico.fase ? "automatico" : fase ?? "automatico";
  const chiaveVista = !aperto ? stato : faseVista === "automatico" ? (automatico.fase ? "inviato" : "bozza") : faseVista;
  const etichetta = stato === "vinto" ? (firmaDigitale == null ? t("Vinto") : t(firmaDigitale ? NOME_VINTA.digitale : NOME_VINTA.senza)) : stato === "perso" ? t("Perso") : stato === "altro" ? t("Altro")
    : faseVista === "automatico" ? t(automatico.fase ? "Inviato al cliente" : "Bozza") : t(fasi[faseVista as keyof typeof fasi]);
  const testoNota = nota && <p className="px-2 pb-2 text-xs text-muted-foreground">{nota}</p>;
  const voceFase = (valore: Fase, nome: string, pallino: string) => (
    <DropdownMenuItem key={valore} disabled={occupato} onSelect={() => valore !== faseVista && onFase?.(valore)} className="gap-2">
      <span className={cn("size-2 shrink-0 rounded-full", PALLINO[pallino])} />
      <span className="flex-1">{nome}</span>
      {valore === faseVista && <Check className="size-4 text-primary" />}
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={caricamento}
          className={cn("h-8 gap-2 rounded-full pl-2.5 pr-2 text-xs font-medium", className)} aria-label={t("Stato commerciale: {stato}", { stato: etichetta })}>
          {occupato ? <Loader2 className="size-3.5 animate-spin" /> : <span className={cn("size-2 rounded-full", PALLINO[chiaveVista] ?? "bg-slate-400")} />}
          <span className="text-muted-foreground">{t("Stato")}:</span>
          <span className="max-w-[14rem] truncate">{etichetta}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {aperto && <>
          {onFase && <>
            <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Fase della trattativa")}</DropdownMenuLabel>
            {voceFase("automatico", t(automatico.fase ? "Inviato al cliente (automatico)" : "Bozza (automatico)"), automatico.fase ? "inviato" : "bozza")}
            {Object.entries(fasi).map(([k, nome]) => automatico.fase && (k === "pronto" || k === "inviato") ? null : voceFase(k as Fase, t(nome), k))}
            <DropdownMenuSeparator />
          </>}
          {(onVinto || onPerso || nota) && <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Esito")}</DropdownMenuLabel>}
          {onVinto && <DropdownMenuItem disabled={occupato} onSelect={onVinto} className="gap-2 text-emerald-700 focus:text-emerald-800"><Trophy className="size-4" />{nomeVinto ?? t("Segna come vinto (anche senza firma)")}</DropdownMenuItem>}
          {onPerso && <DropdownMenuItem disabled={occupato} onSelect={onPerso} className="gap-2 text-rose-700 focus:text-rose-800"><ThumbsDown className="size-4" />{t("Segna come perso")}</DropdownMenuItem>}
          {testoNota}
        </>}
        {!aperto && <>
          <DropdownMenuLabel className="flex items-center gap-2 text-sm"><CircleDot className={cn("size-4", stato === "vinto" ? "text-emerald-600" : stato === "perso" ? "text-rose-600" : "text-muted-foreground")} />{etichetta}</DropdownMenuLabel>
          {onRiapri
            ? <DropdownMenuItem disabled={occupato} onSelect={onRiapri} className="gap-2"><RotateCcw className="size-4" />{t("Riapri il preventivo")}</DropdownMenuItem>
            : testoNota}
        </>}
        {altre.map((a) => <DropdownMenuItem key={a.chiave} disabled={occupato} onSelect={a.onSelect} className="gap-2">{a.icona}{a.nome}</DropdownMenuItem>)}
        <DropdownMenuSeparator />
        <p className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">{t("Cambiare lo stato non invia nulla al cliente: registra anche le consegne a mano o via WhatsApp.")}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
