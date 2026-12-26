/**
 * Un agente nell'elenco (rifatto il 25/12/2026): cosa fa, dove risponde, cosa può e non può fare da solo, quanto ha
 * lavorato e quanto è costato, dove si legge cosa ha detto. Prima: testata colorata, riquadri nei riquadri, sigle.
 */
import { Archive, Copy, Globe, Megaphone, MessageSquare, MoreHorizontal, Phone, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { CANALE_AGENTE, mancaPerAttivare } from "@/lib/cosaPuoFareAgente";
import type { StatoAgente, TipoAgente, UnifiedAgent } from "@/types/unifiedAgent.types";
import { CosaPuoFare } from "./PrimaDiAttivare";

const ICONA: Record<TipoAgente, typeof Phone> = { vocale: Phone, campagna: Megaphone, whatsapp: MessageSquare, chat: Globe, interno: Users };

const STATO: Record<StatoAgente, { label: string; className: string }> = {
  attivo: { label: "Attivo", className: "text-emerald-700 dark:text-emerald-300" },
  bozza: { label: "Bozza", className: "text-muted-foreground" },
  pausa: { label: "In pausa", className: "text-orange-700 dark:text-orange-300" },
  archiviato: { label: "Archiviato", className: "text-muted-foreground" },
};

const numero = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

interface Props {
  agente: UnifiedAgent;
  onClick: () => void;
  onArchive: (id: string) => void;
  onDelete: (id: string) => void;
  onToggleStatus: (id: string, stato: StatoAgente) => void;
  onDuplicate: (id: string) => void;
  onNavigateConversations: (id: string) => void;
  isToggling?: boolean;
  /** Telefono: gli agenti si guardano; accendere, configurare, duplicare ed eliminare si fa dal computer. */
  soloLettura?: boolean;
}

export function AgentCardUnified({ agente, onClick, onArchive, onDelete, onToggleStatus, onDuplicate, onNavigateConversations, isToggling = false, soloLettura = false }: Props) {
  const t = useT();
  const Icona = ICONA[agente.tipo] ?? Users;
  const canale = CANALE_AGENTE[agente.tipo] ?? CANALE_AGENTE.interno;
  const stato = STATO[agente.stato] ?? STATO.bozza;
  const voce = agente.tipo === "vocale" || agente.tipo === "campagna";
  const attivo = agente.stato === "attivo";
  const manca = agente.stato === "archiviato" ? [] : mancaPerAttivare(agente);
  const chiamate = numero(agente.chiamate_totali);
  const cifra = (v: number) => v.toLocaleString(intlCampo());
  // Il costo per agente esiste solo per le telefonate; per gli altri canali non si inventa uno zero.
  const lavoro = voce
    ? chiamate === 0 ? t("Nessuna chiamata finora")
      : `${t(chiamate === 1 ? "{n} chiamata" : "{n} chiamate", { n: cifra(chiamate) })} · ${t("{n} minuti", { n: cifra(Math.round(numero(agente.minuti_totali))) })} · ${numero(agente.costo_totale_crediti).toLocaleString(intlCampo(), { style: "currency", currency: "EUR" })}`
    : agente.tipo === "whatsapp" ? t("Messaggi e risultati nella sua scheda") : null;

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
      <header className="flex items-start gap-3">
        <Icona aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug">{agente.nome}</h3>
          <p className="text-xs text-muted-foreground">{t(canale.dove)}</p>
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <span className={cn("text-xs font-medium", stato.className)}>{t(stato.label)}</span>
          {!soloLettura && agente.stato !== "archiviato" && (
            <Switch checked={attivo} disabled={isToggling} onCheckedChange={() => onToggleStatus(agente.id, attivo ? "pausa" : "attivo")}
              aria-label={attivo ? t("Metti in pausa {nome}", { nome: agente.nome }) : t("Attiva {nome}", { nome: agente.nome })} />
          )}
        </span>
      </header>

      {agente.descrizione && <p className="line-clamp-3 text-sm leading-snug">{agente.descrizione}</p>}
      <CosaPuoFare agente={agente} />
      {manca.length > 0 && <p className="text-[13px] font-medium text-orange-700 dark:text-orange-300">{manca.map((m) => t(m)).join(" · ")}</p>}

      <footer className="mt-auto space-y-2 border-t pt-3">
        {lavoro && <p className="text-[13px] tabular-nums text-foreground/85">{lavoro}</p>}
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onNavigateConversations(agente.id)}>
            {agente.tipo === "whatsapp" ? t("Messaggi del numero") : t("Cosa ha detto")}
          </Button>
          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onClick}>{soloLettura ? t("Apri") : t("Configura")}</Button>
          {!soloLettura && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="ml-auto h-8 w-8" aria-label={t("Azioni di {nome}", { nome: String(agente.nome ?? "") })}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onDuplicate(agente.id)}><Copy className="mr-2 h-4 w-4" /> {t("Duplica")}</DropdownMenuItem>
                {agente.stato !== "archiviato" && <DropdownMenuItem onClick={() => onArchive(agente.id)}><Archive className="mr-2 h-4 w-4" /> {t("Archivia")}</DropdownMenuItem>}
                <DropdownMenuItem className="text-destructive" onClick={() => onDelete(agente.id)}><Trash2 className="mr-2 h-4 w-4" /> {t("Elimina")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </footer>
    </article>
  );
}
