// I colori delle voci del piano: etichetta, scelta dello stato, barra con legenda, filtro e totali.
// La regola sta in lib/orders/generali/coloriVoce.ts; qui solo come si vede.
import { Check, CheckCircle2, CircleDashed, TrendingDown, TrendingUp } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  COLORI_VOCE,
  coloreVoce,
  proponiDefinitiva,
  totaliPerColore,
  type ColoreVoce,
  type StatoVoce,
} from "@/lib/orders/generali/coloriVoce";
import type { TipoVoce } from "@/lib/orders/generali/pianoCategorie";
import type { RigaConfronto } from "@/lib/orders/generali/pianoConti";
import { cn } from "@/lib/utils";
import { euro, euroSegno } from "./formato";

export const NESSUNO_STATO = "__nessuno";

const NOME: Record<ColoreVoce, string> = { maggior_spesa: "Maggior spesa", provvisoria: "Provvisoria", definitiva: "Definitiva" };
const SPIEGA: Record<ColoreVoce, string> = {
  maggior_spesa: "La stima finale è peggiore del previsto. Si calcola da sola e vince sullo stato scelto.",
  provvisoria: "L'importo può ancora cambiare.",
  definitiva: "L'importo non cambierà più.",
};

/** Il nome del colore: sui ricavi la «maggior spesa» è un ricavo più basso del previsto. */
export const nomeColore = (c: ColoreVoce, tipo: TipoVoce = "costo") => (c === "maggior_spesa" && tipo === "ricavo" ? "Minor ricavo" : NOME[c]);

function Icona({ colore, tipo }: { colore: ColoreVoce; tipo?: TipoVoce }) {
  const I = colore === "definitiva" ? CheckCircle2 : colore === "provvisoria" ? CircleDashed : tipo === "ricavo" ? TrendingDown : TrendingUp;
  return <I aria-hidden="true" className="size-3 shrink-0" />;
}

/** Il colore non basta a chi non lo distingue: icona e parola stanno sempre insieme al fondo. */
export function EtichettaColore({ colore, tipo, className }: { colore: ColoreVoce; tipo?: TipoVoce; className?: string }) {
  const tr = useT();
  return (
    <span className={cn("generale-colore-pill", className)} data-colore={colore} title={tr(SPIEGA[colore])}>
      <Icona colore={colore} tipo={tipo} />
      {tr(nomeColore(colore, tipo))}
    </span>
  );
}

/** Le tre scelte dello stato, per i menu (riga, menu della voce, telefono). */
export function ScelteStato({ valore, onScegli }: { valore: StatoVoce | null; onScegli: (s: StatoVoce | null) => void }) {
  const tr = useT();
  return (
    <DropdownMenuRadioGroup value={valore ?? NESSUNO_STATO} onValueChange={(x) => onScegli(x === NESSUNO_STATO ? null : (x as StatoVoce))}>
      <DropdownMenuRadioItem value="provvisoria">{tr("Provvisoria")}</DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="definitiva">{tr("Definitiva")}</DropdownMenuRadioItem>
      <DropdownMenuRadioItem value={NESSUNO_STATO}>{tr("Non indicato")}</DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
}

/**
 * Accanto al nome della voce: l'etichetta del colore (che apre la scelta dello stato, se si può
 * modificare) e, per un costo tutto fatturato e pagato, la proposta «Segna definitiva».
 */
export function StatoVoceRiga({ r, nome, modificabile, pagatoNoto, onSalva }: {
  r: RigaConfronto;
  nome: string;
  modificabile: boolean;
  pagatoNoto: boolean;
  onSalva: (stato: StatoVoce | null) => void;
}) {
  const tr = useT();
  const colore = coloreVoce(r);
  if (!r.voce) return null;
  const stato = r.voce.stato ?? null;
  const proponi = modificabile && proponiDefinitiva(r, pagatoNoto);
  if (!colore && !modificabile) return null;
  const etichetta = colore
    ? <EtichettaColore colore={colore} tipo={r.tipo} />
    : <span className="generale-colore-pill" data-colore="nessuno"><CircleDashed aria-hidden="true" className="size-3" />{tr("Stato")}</span>;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {modificabile ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
              aria-label={tr("Stato di {voce}", { voce: nome })}>
              {etichetta}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <ScelteStato valore={stato} onScegli={onSalva} />
            {colore === "maggior_spesa" && (
              <p className="max-w-56 border-t px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">{tr(SPIEGA.maggior_spesa)}</p>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : etichetta}
      {proponi && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className="generale-colore-proposta" aria-label={tr("Segna definitiva {voce}", { voce: nome })}
              onClick={() => onSalva("definitiva")}>
              <Check aria-hidden="true" className="size-3" />{tr("Segna definitiva")}
            </button>
          </TooltipTrigger>
          <TooltipContent>{tr("Tutta fatturata e tutta pagata: se non arriverà altro, segnala come definitiva.")}</TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}

/** Quante voci di ogni colore ci sono in un gruppo chiuso: puntini con il numero. */
export function ContaColori({ righe }: { righe: readonly RigaConfronto[] }) {
  const tr = useT();
  const t = totaliPerColore(righe);
  const tipo = righe[0]?.tipo;
  return (
    <>
      {COLORI_VOCE.filter((c) => t[c].voci > 0).map((c) => (
        <span key={c} className="generale-colore-pill" data-colore={c}
          title={`${tr(nomeColore(c, tipo))}: ${tr(t[c].voci === 1 ? "{n} voce" : "{n} voci", { n: t[c].voci })}`}>
          <Icona colore={c} tipo={tipo} />{t[c].voci}
          <span className="sr-only"> {tr(nomeColore(c, tipo))}</span>
        </span>
      ))}
    </>
  );
}

/**
 * Sopra la tabella: legenda, filtro e totali in una riga sola. Ogni colore è un pulsante che
 * filtra le voci; accanto, quanto pesa (la stima delle voci; per la maggior spesa, di quanto si sfora).
 */
export function BarraColori({ costi, ricavi, attivi, onCambia, className }: {
  costi: readonly RigaConfronto[];
  ricavi?: readonly RigaConfronto[];
  attivi: readonly ColoreVoce[];
  onCambia: (colori: ColoreVoce[]) => void;
  className?: string;
}) {
  const tr = useT();
  const tc = totaliPerColore(costi);
  const trc = totaliPerColore(ricavi ?? []);
  const ricaviColorati = COLORI_VOCE.some((c) => trc[c].voci > 0);
  const cifra = (c: ColoreVoce, t: typeof tc) => (c === "maggior_spesa" ? euroSegno(t[c].differenza) : euro(t[c].stima));
  const cambia = (c: ColoreVoce) => onCambia(attivi.includes(c) ? attivi.filter((x) => x !== c) : [...attivi, c]);
  return (
    <div className={cn("generale-colori-barra", className)} role="group" aria-label={tr("Stato delle voci: legenda e filtro")}>
      <span className="text-xs font-medium text-muted-foreground">{tr("Costi")}</span>
      {COLORI_VOCE.map((c) => (
        <button key={c} type="button" className="generale-colore-chip" data-colore={c} aria-pressed={attivi.includes(c)}
          title={`${tr(SPIEGA[c])} ${tr(tc[c].voci === 1 ? "{n} voce" : "{n} voci", { n: tc[c].voci })}. ${tr("Tocca per filtrare.")}`}
          onClick={() => cambia(c)}>
          <Icona colore={c} />
          <span>{tr(c === "maggior_spesa" ? "In maggior spesa" : c === "provvisoria" ? "Ancora provvisorio" : "Definitivo")}</span>
          <b className="tabular-nums">{cifra(c, tc)}</b>
        </button>
      ))}
      {ricaviColorati && (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="font-medium">{tr("Ricavi")}</span>
          {COLORI_VOCE.filter((c) => trc[c].voci > 0).map((c) => (
            <span key={c} className="inline-flex items-center gap-1">
              <Icona colore={c} tipo="ricavo" />{tr(nomeColore(c, "ricavo"))} <b className="tabular-nums text-foreground">{c === "maggior_spesa" ? euroSegno(-trc[c].differenza) : euro(trc[c].stima)}</b>
            </span>
          ))}
        </span>
      )}
      {attivi.length > 0 && (
        <button type="button" className="text-xs font-medium text-primary underline-offset-2 hover:underline" onClick={() => onCambia([])}>
          {tr("Mostra tutte")}
        </button>
      )}
    </div>
  );
}
