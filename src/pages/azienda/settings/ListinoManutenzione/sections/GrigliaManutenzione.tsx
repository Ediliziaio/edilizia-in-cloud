/**
 * Manutenzione in una griglia sola: gli impianti nelle righe, gli interventi nelle colonne, il prezzo nell'incrocio.
 *
 * Prima erano tre schede (Impianti, Interventi, Prezzi di manutenzione) e non si capiva che fossero la stessa cosa: un
 * prezzo esiste solo come «questo intervento su questo impianto». Qui lo si vede: una caldaia è una riga, la manutenzione
 * ordinaria una colonna, e nell'incrocio c'è quanto costa al cliente. Una casella vuota è un prezzo che manca.
 * - Il nome dell'impianto apre la sua finestra; l'interruttore lo accende o spegne; ⋮ per eliminarlo.
 * - L'intestazione di un intervento apre un menu: modifica, disattiva, elimina.
 * - Una casella apre il prezzo (o lo crea, con impianto e intervento già scelti).
 * Chi può solo consultare vede la stessa griglia, senza pulsanti.
 */
import { Fragment, useMemo, useState } from "react";
import { MoreVertical, Pencil, Plus, Search, Sparkles, Trash2, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { InterruttoreAttivo } from "./InterruttoreAttivo";
import type { ListinoPrezzo, TipoImpianto, TipoIntervento } from "../types";
import { UNITA_LABEL, categoriaBadge } from "../constants";

interface Props {
  tipiImpianto: TipoImpianto[];
  tipiIntervento: TipoIntervento[];
  listino: ListinoPrezzo[];
  loading: boolean;
  /** Impianti e interventi: solo l'amministratore. */
  puoModificareTipi: boolean;
  /** I prezzi: anche chi ha «Listino & Prezzi» in modifica. */
  puoModificarePrezzi: boolean;
  onImpianto: (t: TipoImpianto | null) => void;
  onIntervento: (t: TipoIntervento | null) => void;
  onPrezzo: (l: ListinoPrezzo | null, incrocio: { impiantoId: string; interventoId: string }) => void;
  onToggle: (tabella: "tipi_impianto" | "tipi_intervento", id: string, attivo: boolean) => void;
  onEliminaImpianto: (id: string) => void;
  onEliminaIntervento: (id: string) => void;
  onCatalogo: () => void;
}

const chiave = (impiantoId: string, interventoId: string) => `${impiantoId}::${interventoId}`;

export function GrigliaManutenzione({
  tipiImpianto, tipiIntervento, listino, loading, puoModificareTipi, puoModificarePrezzi,
  onImpianto, onIntervento, onPrezzo, onToggle, onEliminaImpianto, onEliminaIntervento, onCatalogo,
}: Props) {
  const tr = useT();
  const [cerca, setCerca] = useState("");
  const [stato, setStato] = useState<"attivi" | "tutti">("attivi");

  const prezzi = useMemo(() => {
    const m = new Map<string, ListinoPrezzo[]>();
    for (const l of listino) {
      const k = chiave(l.tipo_impianto_id, l.tipo_intervento_id);
      m.set(k, [...(m.get(k) ?? []), l]);
    }
    return m;
  }, [listino]);

  const impianti = useMemo(() => {
    const q = cerca.trim().toLocaleLowerCase("it");
    return tipiImpianto
      .filter((t) => (stato === "tutti" || t.attivo) && (!q || t.nome.toLocaleLowerCase("it").includes(q)))
      .sort((a, b) => (a.ordine ?? 9999) - (b.ordine ?? 9999) || a.nome.localeCompare(b.nome, "it"));
  }, [tipiImpianto, cerca, stato]);
  const interventi = useMemo(
    () => tipiIntervento.filter((t) => stato === "tutti" || t.attivo),
    [tipiIntervento, stato],
  );
  const nascosti = tipiImpianto.length - tipiImpianto.filter((t) => t.attivo).length
    + tipiIntervento.length - tipiIntervento.filter((t) => t.attivo).length;

  if (loading) return <p className="py-10 text-center text-sm text-muted-foreground">{tr("Caricamento...")}</p>;

  const vuota = tipiImpianto.length === 0 && tipiIntervento.length === 0;

  return (
    <div className="space-y-3">
      {/* Cosa è e a cosa serve, in una riga: senza, tre elenchi di nomi non dicevano niente. */}
      <p className="text-sm text-muted-foreground">
        {tr("Il prezzo al cliente di ogni intervento su ogni impianto: il preventivo di manutenzione lo prende da qui.")}{" "}
        <span className="text-foreground">{tr("Righe: gli impianti che segui. Colonne: gli interventi che fai. Nell'incrocio: il prezzo.")}</span>
      </p>

      {vuota ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <p className="font-medium">{tr("Ancora niente da manutenere")}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {puoModificareTipi
              ? tr("Parti da un catalogo pronto (caldaie, climatizzatori, fotovoltaico…) o aggiungi il primo impianto.")
              : tr("Gli impianti e gli interventi li aggiunge l'amministratore.")}
          </p>
          {puoModificareTipi && (
            <div className="mt-4 flex justify-center gap-2">
              <Button variant="outline" size="sm" onClick={onCatalogo}>
                <Sparkles className="mr-1.5 h-4 w-4" aria-hidden />{tr("Importa un catalogo pronto")}
              </Button>
              <Button size="sm" onClick={() => onImpianto(null)}>
                <Plus className="mr-1.5 h-4 w-4" aria-hidden />{tr("Aggiungi impianto")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 md:flex-row md:items-center">
            <div className="relative md:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={cerca}
                onChange={(e) => setCerca(e.target.value)}
                placeholder={tr("Cerca impianto…")}
                aria-label={tr("Cerca tra gli impianti")}
                className="h-9 pl-9 max-md:h-11"
              />
            </div>
            <Select value={stato} onValueChange={(v) => setStato(v as "attivi" | "tutti")}>
              <SelectTrigger aria-label={tr("Filtra per stato")} className="h-9 w-full md:w-[190px] max-md:h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="attivi">{tr("Solo attivi")}</SelectItem>
                <SelectItem value="tutti">{tr("Anche i disattivati")}</SelectItem>
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground md:ml-auto">
              {tr("Impianti {impianti} · Interventi {interventi} · Prezzi {prezzi}", {
                impianti: tipiImpianto.length, interventi: tipiIntervento.length, prezzi: listino.length,
              })}
              {stato === "attivi" && nascosti > 0 ? tr(" · disattivati nascosti: {n}", { n: nascosti }) : ""}
            </span>
          </div>

          <div className="overflow-x-auto rounded-md border">
            <table className="w-full border-collapse text-[13px]" aria-label={tr("Prezzi di manutenzione: impianti per interventi")}>
              <thead className="bg-muted/40">
                <tr>
                  <th scope="col" className="sticky left-0 z-10 min-w-[240px] border-b bg-muted/40 px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                    {tr("Impianto")} <span className="font-normal">↓</span> · {tr("Intervento")} <span className="font-normal">→</span>
                  </th>
                  {interventi.map((t) => {
                    const cat = categoriaBadge(t.categoria);
                    const testa = (
                      <span className="flex flex-col items-start gap-0.5 text-left">
                        <span className={cn("font-medium text-foreground", !t.attivo && "text-muted-foreground line-through")}>{t.nome}</span>
                        <span className="text-[11px] font-normal text-muted-foreground">
                          {tr(cat.label)}{t.durata_stimata_h != null ? ` · ${t.durata_stimata_h} h` : ""}
                        </span>
                      </span>
                    );
                    return (
                      <th key={t.id} scope="col" className="min-w-[150px] border-b border-l px-2 py-1.5 align-top">
                        {puoModificareTipi ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button type="button" className="w-full rounded px-1 py-0.5 hover:bg-muted" aria-label={tr("Intervento {nome}: modifica, disattiva o elimina", { nome: t.nome })}>
                                {testa}
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                              <DropdownMenuItem onClick={() => onIntervento(t)}><Pencil className="mr-2 h-4 w-4" />{tr("Modifica")}</DropdownMenuItem>
                              <DropdownMenuItem onClick={() => onToggle("tipi_intervento", t.id, !t.attivo)}>
                                <Power className="mr-2 h-4 w-4" />{t.attivo ? tr("Disattiva") : tr("Riattiva")}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => onEliminaIntervento(t.id)}>
                                <Trash2 className="mr-2 h-4 w-4" />{tr("Elimina")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : <div className="px-1 py-0.5">{testa}</div>}
                      </th>
                    );
                  })}
                  {puoModificareTipi && (
                    <th scope="col" className="w-[130px] border-b border-l px-2 py-1.5 text-left">
                      <Button variant="ghost" size="sm" className="h-8 px-2 text-orange-700" onClick={() => onIntervento(null)}>
                        <Plus className="mr-1 h-4 w-4" aria-hidden />{tr("Intervento")}
                      </Button>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {impianti.length === 0 && (
                  <tr>
                    <td colSpan={interventi.length + 2} className="px-3 py-8 text-center text-muted-foreground">
                      {tipiImpianto.length === 0 ? tr("Nessun impianto: aggiungine uno qui sotto.") : tr("Nessun impianto corrisponde alla ricerca.")}
                    </td>
                  </tr>
                )}
                {impianti.map((imp) => (
                  <Fragment key={imp.id}>
                    <tr className="group border-b last:border-b-0 hover:bg-muted/30">
                      <th scope="row" className="sticky left-0 z-10 bg-background px-3 py-1.5 text-left font-normal group-hover:bg-muted/30">
                        <div className="flex items-center gap-2">
                          <InterruttoreAttivo
                            nome={imp.nome}
                            attivo={imp.attivo}
                            puoModificare={puoModificareTipi}
                            onCambia={(a) => onToggle("tipi_impianto", imp.id, a)}
                          />
                          <span className="shrink-0 text-base leading-none" aria-hidden>{imp.icona ?? "🔧"}</span>
                          {puoModificareTipi ? (
                            <button type="button" onClick={() => onImpianto(imp)} className={cn("min-w-0 truncate text-left font-medium hover:underline", !imp.attivo && "text-muted-foreground line-through")}>
                              {imp.nome}
                            </button>
                          ) : <span className={cn("min-w-0 truncate font-medium", !imp.attivo && "text-muted-foreground")}>{imp.nome}</span>}
                          {puoModificareTipi && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="ml-auto h-7 w-7 shrink-0" aria-label={tr("Azioni per {nome}", { nome: imp.nome })}>
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => onImpianto(imp)}><Pencil className="mr-2 h-4 w-4" />{tr("Modifica")}</DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => onEliminaImpianto(imp.id)}>
                                  <Trash2 className="mr-2 h-4 w-4" />{tr("Elimina")}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </th>
                      {interventi.map((int) => {
                        const qui = prezzi.get(chiave(imp.id, int.id)) ?? [];
                        const p = qui[0];
                        const incrocio = { impiantoId: imp.id, interventoId: int.id };
                        const etichetta = `${imp.nome} · ${int.nome}`;
                        if (!p) {
                          return (
                            <td key={int.id} className="border-l px-2 py-1.5">
                              {puoModificarePrezzi ? (
                                <button
                                  type="button"
                                  onClick={() => onPrezzo(null, incrocio)}
                                  aria-label={tr("Aggiungi il prezzo di {voce}", { voce: etichetta })}
                                  className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-muted-foreground/60 hover:bg-orange-50 hover:text-orange-700"
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden />{tr("prezzo")}
                                </button>
                              ) : <span className="px-1 text-muted-foreground/50">—</span>}
                            </td>
                          );
                        }
                        const unita = p.unita && p.unita !== "intervento" ? ` / ${tr(UNITA_LABEL[p.unita as keyof typeof UNITA_LABEL] ?? p.unita).toLowerCase()}` : "";
                        const contenuto = (
                          <>
                            <span className={cn("font-medium tabular-nums", !p.attivo && "text-muted-foreground line-through")}>{formatCurrency(Number(p.prezzo_base) || 0)}</span>
                            <span className="text-[11px] text-muted-foreground">{unita}{qui.length > 1 ? ` · +${qui.length - 1}` : ""}</span>
                          </>
                        );
                        return (
                          <td key={int.id} className="border-l px-2 py-1.5" title={[`IVA ${p.iva_percentuale ?? 22}%`, p.note].filter(Boolean).join(" · ")}>
                            {puoModificarePrezzi ? (
                              <button
                                type="button"
                                onClick={() => onPrezzo(p, incrocio)}
                                aria-label={tr("Prezzo di {voce}: {prezzo}", { voce: etichetta, prezzo: formatCurrency(Number(p.prezzo_base) || 0) })}
                                className="flex w-full items-baseline gap-1 rounded px-1 py-0.5 text-left hover:bg-muted"
                              >
                                {contenuto}
                              </button>
                            ) : <span className="flex items-baseline gap-1 px-1">{contenuto}</span>}
                          </td>
                        );
                      })}
                      {puoModificareTipi && <td className="border-l" />}
                    </tr>
                  </Fragment>
                ))}
                {puoModificareTipi && (
                  <tr className="border-t">
                    <td colSpan={interventi.length + 2} className="sticky left-0 px-2 py-1.5">
                      <Button variant="ghost" size="sm" className="h-8 px-2 text-orange-700" onClick={() => onImpianto(null)}>
                        <Plus className="mr-1 h-4 w-4" aria-hidden />{tr("Impianto")}
                      </Button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {interventi.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {puoModificareTipi
                ? tr("Nessun intervento: aggiungi il primo con «+ Intervento» in alto a destra della griglia.")
                : tr("Nessun intervento: li aggiunge l'amministratore.")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
