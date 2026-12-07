import { useState } from "react";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
/**
 * Tabella degli impianti — la vista "elenco" della manutenzione, gemella della
 * tabella dell'assistenza.
 *
 * Desktop: stessa tabella dell'assistenza — selezione, Tipo, Cliente · Impianto,
 * Priorità, Prossima manutenzione, Stato, Tecnico assegnato, e la freccia per
 * aprire. Priorità e tecnico non esistono sull'impianto: la priorità è l'urgenza
 * dedotta dallo stato, il tecnico è quello del piano.
 * Mobile: righe compatte come le assistenze (pallino, titolo, cliente, stato).
 */
import { format } from "date-fns";
import { Calendar, User, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { STATO_MANUT_META, etichettaScadenza, type StatoManutenzione } from "@/lib/manutenzione/statoManutenzione";
import type { ImpiantoStato, PrioritaManutenzione } from "@/components/manutenzione/ManutenzionePipeline";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// Colori del pallino / dell'etichetta a destra su mobile, per stato.
const DOT: Record<StatoManutenzione, string> = {
  scaduta: "bg-red-500",
  in_scadenza: "bg-amber-500",
  in_regola: "bg-emerald-500",
  senza_piano: "bg-slate-300",
};
const TESTO: Record<StatoManutenzione, string> = {
  scaduta: "text-red-600",
  in_scadenza: "text-amber-600",
  in_regola: "text-emerald-600",
  senza_piano: "text-slate-500",
};
const PRIORITA_META: Record<Exclude<PrioritaManutenzione, null>, { label: string; badge: string }> = {
  alta: { label: "Alta", badge: "bg-red-100 text-red-700 border-red-200" },
  media: { label: "Media", badge: "bg-amber-100 text-amber-700 border-amber-200" },
  bassa: { label: "Bassa", badge: "bg-emerald-100 text-emerald-700 border-emerald-200" },
};

function tipoLabel(tipo: string) {
  return tipo.replace(/_/g, " ");
}

function garanziaBadge(date: string | null, t: (testo: string, valori?: Record<string, string | number>) => string) {
  if (!date) return null;
  const giorni = Math.ceil((new Date(date).getTime() - Date.now()) / 86400000);
  if (giorni < 0) return <Badge className="bg-red-100 text-red-700 text-[10px]">{t("Garanzia scaduta")}</Badge>;
  if (giorni < 90) return <Badge className="bg-yellow-100 text-yellow-800 text-[10px]">{t("Garanzia {giorni}gg", { giorni })}</Badge>;
  return <Badge className="bg-emerald-100 text-emerald-700 text-[10px]">{t("Garanzia ok")}</Badge>;
}

function ScadenzaCella({ iso }: { iso: string | null }) {
  const t = useT();
  if (!iso) return <span className="text-muted-foreground">—</span>;
  const scaduta = new Date(iso).getTime() < Date.now();
  const testo = format(new Date(iso), "d MMM yyyy", { locale: dateFnsCampo() });
  if (scaduta) {
    return <Badge className="bg-red-100 text-red-700">{t("Scaduta {valore}", { valore: format(new Date(iso), "dd/MM/yy") })}</Badge>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
      <Calendar className="h-3.5 w-3.5" />{testo}
    </span>
  );
}

export function ImpiantiTable({
  impianti, onOpen, selezionati, onToggle, onToggleTutti, tutteSelezionate,
}: {
  impianti: ImpiantoStato[];
  onOpen: (id: string) => void;
  selezionati?: Set<string>;
  onToggle?: (id: string) => void;
  onToggleTutti?: () => void;
  tutteSelezionate?: boolean;
}) {
  const t = useT();
  const selezionabile = !!onToggle;
  const [tabella, setTabella] = useState<HTMLDivElement | null>(null);
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  const clienteDi = (im: ImpiantoStato) => [im.customer?.first_name, im.customer?.last_name].filter(Boolean).join(" ");
  const tab = useTabellaAScelta<ImpiantoStato>("impianti_manutenzione", [
    { chiave: "codice", titolo: t("Codice"), valore: (im) => im.codice, prima: true, classe: "w-28" },
    { chiave: "tipo", titolo: t("Tipo"), valore: (im) => tipoLabel(im.tipo_impianto), classe: "w-32" },
    { chiave: "cliente", titolo: t("Cliente"), valore: clienteDi },
    { chiave: "marca", titolo: t("Marca e modello"), valore: (im) => [im.marca, im.modello].filter(Boolean).join(" ") },
    { chiave: "contratto", titolo: t("Contratto"), valore: (im) => im.contrattoNome },
    { chiave: "priorita", titolo: t("Priorità"), valore: (im) => (im.priorita === "alta" ? 3 : im.priorita === "media" ? 2 : im.priorita === "bassa" ? 1 : 0) },
    { chiave: "scadenza", titolo: t("Prossima manutenzione"), valore: (im) => im.prossimaScadenza },
    { chiave: "stato", titolo: t("Stato"), valore: (im) => STATO_MANUT_META[im.stato].label },
    { chiave: "assegnato", titolo: t("Assegnato"), valore: (im) => im.tecnicoNome },
    { chiave: "garanzia", titolo: t("Garanzia"), valore: (im) => im.garanzia_scadenza },
    { chiave: "apri", titolo: t("Apri la manutenzione"), ultima: true, nascosta: true, classe: "w-10" },
  ]);
  const righe = tab.ordina(impianti);
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      {/* Mobile: righe compatte come l'assistenza. */}
      {/* Righe anche da tablet (fino a 1024): a 768 la tabella scorreva di lato (collaudo 23/11/2026). */}
      <ul className="divide-y lg:hidden">
        {impianti.map((im) => {
          const meta = STATO_MANUT_META[im.stato];
          const cliente = [im.customer?.first_name, im.customer?.last_name].filter(Boolean).join(" ") || "—";
          return (
            <li key={im.id}>
              <button
                type="button"
                onClick={() => onOpen(im.id)}
                className="tap-compact flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/50 active:bg-muted"
              >
                <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT[im.stato])} title={meta.label} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold capitalize leading-tight">
                    {tipoLabel(im.tipo_impianto)}
                    {im.marca && <span className="ml-1 font-normal text-muted-foreground">{im.marca}{im.modello ? ` ${im.modello}` : ""}</span>}
                  </p>
                  <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                    {im.codice && <span className="shrink-0 font-mono font-semibold">{im.codice}</span>}
                    {im.codice && <span aria-hidden>·</span>}
                    <span className="truncate">{cliente}</span>
                    {im.prossimaScadenza && (
                      <>
                        <span aria-hidden>·</span>
                        <span className="shrink-0">{etichettaScadenza(im.prossimaScadenza)}</span>
                      </>
                    )}
                  </div>
                </div>
                <span className={cn("max-w-[5rem] shrink-0 text-right text-[11px] font-medium leading-tight", TESTO[im.stato])}>
                  {meta.label}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* Tablet/desktop: stessa tabella dell'assistenza. */}
      <div className="hidden lg:block">
        <div className="flex justify-end px-3 pt-2"><SceltaColonne colonne={tab.scelta} compatto /></div>
        <BarraScorrimentoOrizzontale contenitore={tabella} className="mx-3" />
            <Table wrapperRef={setTabella} className="whitespace-nowrap [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3">
          <TableHeader>
            <TableRow>
              {selezionabile && (
                <TableHead className="w-10">
                  <Checkbox checked={!!tutteSelezionate} onCheckedChange={onToggleTutti} aria-label={t("Seleziona tutte le manutenzioni")} />
                </TableHead>
              )}
              {tab.teste("h-12 px-4 align-middle font-medium text-muted-foreground")}
            </TableRow>
          </TableHeader>
          <TableBody>
            {righe.map((im) => {
              const meta = STATO_MANUT_META[im.stato];
              const cliente = [im.customer?.first_name, im.customer?.last_name].filter(Boolean).join(" ") || "—";
              const sel = !!selezionati?.has(im.id);
              return (
                <TableRow key={im.id} onClick={() => onOpen(im.id)} className={cn("cursor-pointer", im.stato === "scaduta" && "bg-red-50/50 dark:bg-red-950/10")}>
                  {selezionabile && (
                    <TableCell onClick={(event) => event.stopPropagation()}>
                      <Checkbox checked={sel} onCheckedChange={() => onToggle?.(im.id)} aria-label={t("Seleziona {tipo_impianto}", { tipo_impianto: String(tipoLabel(im.tipo_impianto) ?? "") })} />
                    </TableCell>
                  )}
                  {tab.celle({
                    codice: (
                  <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-muted-foreground">{im.codice || "—"}</TableCell>
                    ),
                    tipo: (
                  <TableCell>
                    <Badge variant="outline" className="max-w-[7.5rem] justify-start truncate capitalize">{tipoLabel(im.tipo_impianto)}</Badge>
                  </TableCell>
                    ),
                    cliente: (
                  <TableCell className="font-medium">{cliente}</TableCell>
                    ),
                    marca: (
                  <TableCell>{[im.marca, im.modello].filter(Boolean).join(" ") || "—"}</TableCell>
                    ),
                    contratto: (
                  <TableCell>{im.contrattoNome || "—"}</TableCell>
                    ),
                    priorita: (
                  <TableCell>
                    {im.priorita ? (
                      <Badge variant="outline" className={cn("font-medium", PRIORITA_META[im.priorita].badge)}>{t(PRIORITA_META[im.priorita].label)}</Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                    ),
                    scadenza: (
                  <TableCell><ScadenzaCella iso={im.prossimaScadenza} /></TableCell>
                    ),
                    stato: (
                  <TableCell>
                    <Badge className={cn(meta.badge)}>{meta.label}</Badge>
                  </TableCell>
                    ),
                    assegnato: (
                  <TableCell className="text-sm">
                    {im.tecnicoNome ? (
                      <span className="inline-flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />{im.tecnicoNome}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{t("Non assegnato")}</span>
                    )}
                  </TableCell>
                    ),
                    garanzia: (
                  <TableCell>{garanziaBadge(im.garanzia_scadenza, t) ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    ),
                    apri: (
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <Button variant="ghost" size="icon" onClick={() => onOpen(im.id)} aria-label={t("Apri la manutenzione")}>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </TableCell>
                    ),
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
