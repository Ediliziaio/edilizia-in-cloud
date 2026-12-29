/**
 * La tabella delle lavorazioni degli otto preventivatori a computo (25/12/2026): una sola, al posto di
 * otto copie. I capitoli stanno in una colonna a lato, come nel computo metrico, si riordinano con le loro
 * voci e le righe restano su una riga.
 *
 * Il modulo passa solo ciò che cambia (`ConfigTabellaCapitoli`): capitoli frequenti, unità, come si calcola
 * l'importo di una riga e il selettore del listino. I conti non sono qui.
 */
import { NotaMisuraPasso2 } from "@/components/preventivatore/MisurePasso2";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp, Copy, HardHat, MapPin, Package, Pencil, Plus, Search, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { aggiornaProgressioneDaValore } from "@/lib/preventivi/progressioneVoce";
import { VoceDettagli } from "@/components/computo/VoceDettagli";
import { MiniaturaProdotto } from "@/components/preventivatore/MiniaturaProdotto";
import { ColonnaCapitoli } from "@/components/computo/ColonnaCapitoli";
import { CAPITOLO_DI_SERIE, spostaCapitolo, spostaVoceNelCapitolo } from "@/lib/moduli/capitoliComputo";
import type { MisuraRiga } from "@/lib/computo/vociDettagli";
import type { ProgressioneVoce } from "@/lib/preventivi/progressioneVoce";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useDatoRichiestoInTabella } from "@/hooks/useCompletamentoProgressivo";

/** Classe colore del badge margine per fascia % (rosso < 15, arancio < 30, verde). */
function margineTone(pct: number): string {
  if (pct < 15) return "border-rose-200 bg-rose-50 text-rose-700";
  if (pct < 30) return "border-orange-200 bg-orange-50 text-orange-700";
  return "border-emerald-200 bg-emerald-50 text-emerald-700";
}

/** Costo, margine e quota materiali/manodopera di una riga (stessa formula di prima della riscrittura). */
function margineDiRiga(voce: VoceTabella, importo: number | null) {
  const costoUnit = Math.max(0, voce.costo_materiali ?? 0) + Math.max(0, voce.costo_manodopera ?? 0);
  const costoTot = costoUnit * (voce.progressione_dati?.basePrezzo === "corpo" ? 1 : Math.max(0, voce.quantita));
  const margineEur = (importo ?? 0) - costoTot;
  const marginePct = importo && importo > 0 ? (margineEur / importo) * 100 : 0;
  const matQuota = costoUnit > 0 ? Math.round(((voce.costo_materiali ?? 0) / costoUnit) * 100) : 0;
  const hasCosto = importo !== null && costoUnit > 0 && (!voce.progressione_dati?.costo || voce.progressione_dati.costo.stato === "confermato");
  return { costoUnit, costoTot, margineEur, marginePct, matQuota, hasCosto };
}

/** Una voce del computo, con i campi che hanno in comune gli otto moduli. */
export interface VoceTabella {
  id: string;
  capitolo_nome: string;
  descrizione: string;
  unita_misura: string;
  quantita: number | null;
  prezzo_unitario: number | null;
  costo_materiali: number | null;
  costo_manodopera: number | null;
  sconto_pct: number;
  ordine: number;
  descrizione_estesa?: string | null;
  immagine_url?: string | null;
  fonte?: string | null;
  ambiente?: string | null;
  misure?: MisuraRiga[] | null;
  opzionale?: boolean | null;
  oneri_sicurezza?: boolean | null;
  progressione_dati?: ProgressioneVoce | null;
}

export interface ConfigTabellaCapitoli<V extends VoceTabella, P> {
  /** Il prefisso degli id dei campi: `rst`, `bgn`… */
  prefisso: string;
  capitoliFrequenti: readonly string[];
  unita: readonly V["unita_misura"][];
  /** Il nome di capitolo suggerito nel campo vuoto. */
  esempio: string;
  importoRiga: (voce: V) => number | null;
  /** Il selettore del listino del modulo. */
  Selettore: ComponentType<{ open: boolean; onOpenChange: (open: boolean) => void; onPick: (voci: P[]) => void | false; targetCapitolo?: string; vociPresenti?: readonly string[] }>;
  daListino: (scelta: P, contesto: { progetto_id: string; company_id: string; capitolo_nome: string; ordine: number }) => V;
}

const DEFAULT_CAPITOLO = CAPITOLO_DI_SERIE;
const MAX_VOCI = 5000;
const MAX_CAPITOLI = 200;
const ETICHETTA_CAMPO = "mb-1 block text-xs font-medium text-slate-600 lg:hidden";
const CAMPO_VOCE = "h-10 w-full min-w-0 bg-white px-2 text-base shadow-none focus:border-blue-400 lg:h-7 lg:border-transparent lg:bg-transparent lg:px-1.5 lg:text-[13px] lg:hover:border-slate-200 lg:focus:bg-white";

export interface PropsTabellaCapitoli<V extends VoceTabella> {
  value: V[];
  onChange: (voci: V[]) => void;
  emptyCapitoli: string[];
  onCapitoli: (nomi: string[]) => void;
  onRename: (prima: string, dopo: string) => void;
  onEliminaCapitolo: (nome: string) => void;
  onAdd: (capitolo: string) => string | undefined;
  progettoId: string;
  companyId: string;
  /** Chi guarda può vedere costi e margine (permesso): senza, la riga non ne mostra e non ne fa scrivere. */
  conCosti: boolean;
  showMargine: boolean;
}

export function TabellaCapitoli<V extends VoceTabella, P>({ config, value, onChange, emptyCapitoli, onCapitoli, onRename, onEliminaCapitolo, onAdd, progettoId, companyId, conCosti, showMargine }: PropsTabellaCapitoli<V> & { config: ConfigTabellaCapitoli<V, P> }) {
  const t = useT();
  const { prefisso, capitoliFrequenti, unita, esempio, importoRiga, Selettore, daListino } = config;
  const [ricerca, setRicerca] = useState("");
  const [costoAperto, setCostoAperto] = useState<Set<string>>(() => new Set());
  const [descAperta, setDescAperta] = useState<Set<string>>(() => new Set());
  const [capitoloScelto, setCapitoloScelto] = useState<string | null>(null);
  const [stato, setStato] = useState<"tutte" | "senza-prezzo" | "con-misure">("tutte");
  const [aperta, setAperta] = useState<string | null>(null);
  const [voceDaCompilare, setVoceDaCompilare] = useState<string | null>(null);
  const descrizioneNuova = useRef<HTMLTextAreaElement | null>(null);
  const [chiusi, setChiusi] = useState<Set<string>>(() => new Set(value.length > 60 ? [...value.map((v) => v.capitolo_nome?.trim() || DEFAULT_CAPITOLO), ...emptyCapitoli] : []));
  const conteggioPrecedente = useRef(value.length);
  const [dialog, setDialog] = useState<{ originale?: string } | null>(null);
  const [nome, setNome] = useState("");
  const [errore, setErrore] = useState("");
  const [pickerCapitolo, setPickerCapitolo] = useState<string | null>(null);

  const capitoli = useMemo(() => {
    const gruppi = new Map<string, { voce: V; indice: number }[]>();
    value.forEach((voce, indice) => {
      const k = voce.capitolo_nome?.trim() || DEFAULT_CAPITOLO;
      if (!gruppi.has(k)) gruppi.set(k, []);
      gruppi.get(k)!.push({ voce, indice });
    });
    for (const n of emptyCapitoli) if (!gruppi.has(n)) gruppi.set(n, []);
    return [...gruppi].map(([n, righe]) => ({ nome: n, righe }));
  }, [value, emptyCapitoli]);

  // Un computo importato con centinaia di voci si apre dall'indice dei capitoli,
  // senza costringere a scorrere tutte le lavorazioni del primo capitolo.
  useEffect(() => {
    if (conteggioPrecedente.current <= 60 && value.length > 60) setChiusi(new Set(capitoli.map((c) => c.nome)));
    conteggioPrecedente.current = value.length;
  }, [value, capitoli]);

  // Appena si aggiunge una lavorazione, il cursore salta nella sua descrizione: pronta da scrivere.
  useLayoutEffect(() => {
    descrizioneNuova.current?.focus();
  }, [voceDaCompilare]);

  /** Invio nel prezzo: il cursore scende al prezzo della voce sotto, anche nel capitolo dopo. */
  const prezzoSotto = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const tutti = [...document.querySelectorAll<HTMLInputElement>("input[data-prezzo-voce]")];
    tutti[tutti.indexOf(e.currentTarget) + 1]?.focus();
  };

  const apri = (originale?: string) => { setNome(originale ?? ""); setErrore(""); setDialog({ originale }); };
  const salvaNome = () => {
    const prossimo = nome.trim();
    if (!prossimo) { setErrore(t("Inserisci il nome del capitolo.")); return; }
    if (capitoli.some((c) => c.nome.toLocaleLowerCase("it") === prossimo.toLocaleLowerCase("it") && c.nome !== dialog?.originale)) { setErrore(t("Questo capitolo esiste già.")); return; }
    if (dialog?.originale) onRename(dialog.originale, prossimo);
    else onCapitoli([...emptyCapitoli, prossimo]);
    setCapitoloScelto(null); setDialog(null);
  };

  const daPrezzare = (v: V) => !v.prezzo_unitario || v.prezzo_unitario <= 0;
  const daCompletare = (v: V) => daPrezzare(v) || !v.quantita || !v.descrizione?.trim();
  const totaleCapitolo = (righe: { voce: V }[]) => righe.reduce((s, { voce: v }) => s + (v.opzionale ? 0 : importoRiga(v) ?? 0), 0);
  const filtro = ricerca.trim().toLocaleLowerCase("it");
  const selezionato = capitoli.some((c) => c.nome === capitoloScelto) ? capitoloScelto : null;

  const conColonna = capitoli.length > 1;
  const trovata = (capitolo: string, voce: V) => {
    const corrisponde = !filtro || capitolo.toLocaleLowerCase("it").includes(filtro) || voce.descrizione.toLocaleLowerCase("it").includes(filtro);
    return corrisponde && (stato === "tutte" || (stato === "senza-prezzo" ? daPrezzare(voce) : (voce.misure?.length ?? 0) > 0));
  };

  const visibili = capitoli.map((c, indice) => ({
    ...c,
    numero: indice + 1,
    righeVisibili: c.righe.filter(({ voce }) => {
      if (voce.id === aperta) return true;
      return trovata(c.nome, voce);
    }),
  })).filter((c) => !selezionato || c.nome === selezionato).filter((c) => (!filtro && stato === "tutte") || c.righeVisibili.length);

  // «Completa il dato»: apre il capitolo della voce (e i dettagli, per materiale e costo) senza filtri davanti.
  useDatoRichiestoInTabella(value, (voceId, dettagli) => {
    const cap = value.find((v) => v.id === voceId)?.capitolo_nome?.trim() || DEFAULT_CAPITOLO;
    setRicerca(""); setStato("tutte"); setCapitoloScelto(null);
    setChiusi((prev) => { if (!prev.has(cap)) return prev; const next = new Set(prev); next.delete(cap); return next; });
    if (dettagli) setAperta(voceId);
  });

  const scegliCapitolo = (n: string | null) => { setAperta(null); setCapitoloScelto(n); setRicerca(""); setStato("tutte"); if (n) setChiusi((prev) => { const next = new Set(prev); next.delete(n); return next; }); };

  const updateVoce = (id: string, patch: Partial<VoceTabella>) => {
    onChange(value.map((v) => {
      if (v.id !== id) return v;
      const next = { ...v, ...patch } as V;
      if ("quantita" in patch) next.progressione_dati = aggiornaProgressioneDaValore(next.progressione_dati, "quantita", patch.quantita);
      if ("prezzo_unitario" in patch) next.progressione_dati = aggiornaProgressioneDaValore(next.progressione_dati, "vendita", patch.prezzo_unitario);
      return next;
    }));
  };
  const aggiornaCosto = (voce: V, campo: "costo_materiali" | "costo_manodopera", valore: number | null) => {
    const p = voce.progressione_dati;
    const stato = p?.costo?.stato;
    if (stato !== "da_definire" && stato !== "confermato") {
      updateVoce(voce.id, { [campo]: valore ?? 0 });
      return;
    }
    // Come nel riepilogo progressivo, uno zero scritto completa la quota, un campo vuoto no.
    const materiali = campo === "costo_materiali" ? valore : voce.costo_materiali;
    const manodopera = campo === "costo_manodopera" ? valore : voce.costo_manodopera;
    const totale = materiali != null && materiali >= 0 && manodopera != null && manodopera >= 0
      ? materiali + manodopera : 0;
    updateVoce(voce.id, {
      [campo]: valore,
      progressione_dati: aggiornaProgressioneDaValore(p, "costo", totale > 0 ? totale : null),
    });
  };
  const deleteVoce = (id: string) => onChange(value.filter((v) => v.id !== id).map((v, i) => ({ ...v, ordine: i })));
  const duplicateVoce = (id: string) => {
    const idx = value.findIndex((v) => v.id === id);
    if (idx < 0) return;
    const orig = value[idx];
    // Senza l'identità dell'originale: con quella il server rifiuta tutto il computo («Duplicate stable row
    // identity») e da lì in poi non si salva più niente.
    const copy: V = { ...orig, id: crypto.randomUUID(), analisi_riga_id: null, ordine: idx + 1 };
    // Il cursore va nella copia: di solito cambiano solo due parole o una misura.
    setVoceDaCompilare(copy.id);
    const next = [...value];
    next.splice(idx + 1, 0, copy);
    onChange(next.map((v, i) => ({ ...v, ordine: i })));
  };
  /** Una riga vuota nel capitolo, aperta e col cursore già dentro. */
  const aggiungi = (capitolo: string) => {
    setRicerca(""); setStato("tutte");
    setChiusi((prev) => { if (!prev.has(capitolo)) return prev; const next = new Set(prev); next.delete(capitolo); return next; });
    setVoceDaCompilare(onAdd(capitolo) ?? null);
  };
  const conVoci = capitoli.filter((c) => c.righe.length).length;
  const handlePick = (capitolo: string) => (scelte: P[]) => {
    const nuove = scelte.map((picked, n) => daListino(picked, { progetto_id: progettoId, company_id: companyId, capitolo_nome: capitolo, ordine: value.length + n }));
    onChange([...value, ...nuove]);
    setPickerCapitolo(null);
  };

  return (
    <section aria-label={t("Capitoli del computo")} className="min-w-0">
      <div className={cn("grid min-w-0 items-start gap-3", conColonna && "xl:grid-cols-[200px_minmax(0,1fr)]")}>
        {conColonna && (
          <ColonnaCapitoli scelto={selezionato} onScegli={scegliCapitolo} capitoli={capitoli.map((c) => ({
            nome: c.nome, voci: c.righe.length, importo: totaleCapitolo(c.righe),
            daCompletare: c.righe.filter(({ voce }) => daCompletare(voce)).length,
            trovate: filtro || stato !== "tutte" ? c.righe.filter(({ voce }) => trovata(c.nome, voce)).length : undefined,
          }))} />
        )}
        <div className="min-w-0 space-y-2">
          {conColonna && (
            <div className="xl:hidden">
              <Select value={selezionato ?? "__tutti__"} onValueChange={(v) => scegliCapitolo(v === "__tutti__" ? null : v)}>
                <SelectTrigger aria-label={t("Capitolo da visualizzare")} className="h-10 max-w-sm bg-white text-sm lg:h-8 lg:text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__tutti__">{t("Tutti i capitoli ·")} {value.length} {value.length === 1 ? t("voce") : t("voci")}</SelectItem>
                  {capitoli.map((c, n) => <SelectItem key={c.nome} value={c.nome}>{String(n + 1).padStart(2, "0")} · {c.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {!!capitoli.length && (
            <div className="flex flex-wrap items-center gap-1.5">
              {!!value.length && (
                <div className="relative min-w-[12rem] flex-1 max-lg:basis-full">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input type="search" aria-label={t("Cerca lavorazioni")} placeholder={t("Cerca una lavorazione")} className="h-10 bg-white pl-8 text-base lg:h-9 lg:text-sm" value={ricerca} onChange={(e) => setRicerca(e.target.value)} />
                </div>
              )}
              {!!value.length && (
                <div role="group" aria-label={t("Filtra lavorazioni")} className="flex items-center gap-0.5">
                  {([["tutte", t("Tutte"), null], ["senza-prezzo", t("Da prezzare"), value.filter(daPrezzare).length], ["con-misure", t("Con misure"), value.filter((v) => (v.misure?.length ?? 0) > 0).length]] as const).map(([id, label, count]) => (
                    <button key={id} type="button" aria-pressed={stato === id} onClick={() => setStato(id)} className={cn("inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs lg:h-9",
                      stato === id ? "border-orange-200 bg-orange-50 font-medium text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "border-transparent text-slate-600 hover:bg-slate-100")}>
                      {label}{count != null && <span className={cn("tabular-nums", stato === id ? "text-current" : "text-slate-400")}>{count}</span>}
                    </button>
                  ))}
                </div>
              )}
              <div className="ml-auto flex items-center gap-1.5">
                <Button variant="ghost" size="icon" className="h-10 w-10 lg:h-9 lg:w-9" title={chiusi.size ? t("Espandi tutti i capitoli") : t("Comprimi tutti i capitoli")} aria-label={chiusi.size ? t("Espandi tutti i capitoli") : t("Comprimi tutti i capitoli")} onClick={() => setChiusi(chiusi.size ? new Set() : new Set(capitoli.map((c) => c.nome)))}>{chiusi.size ? <ChevronsDown className="h-4 w-4" /> : <ChevronsUp className="h-4 w-4" />}</Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="h-10 gap-1 lg:h-9" disabled={capitoli.length >= MAX_CAPITOLI}><Plus className="h-4 w-4" />{t("Capitolo")}<ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuItem onSelect={() => apri()}><Plus className="mr-2 h-4 w-4" />{t("Nuovo capitolo")}</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("Capitoli frequenti")}</DropdownMenuLabel>
                    {capitoliFrequenti.map((n) => <DropdownMenuItem key={n} disabled={capitoli.some((c) => c.nome.toLocaleLowerCase("it") === n.toLocaleLowerCase("it"))} onSelect={() => onCapitoli([...emptyCapitoli, n])}>{n}</DropdownMenuItem>)}
                  </DropdownMenuContent>
                </DropdownMenu>
                {/* Il pulsante pieno della pagina è uno solo: «Salva e continua», nel piede. */}
                <Button size="sm" variant="outline" className="h-10 border-orange-300 text-orange-700 hover:bg-orange-50 hover:text-orange-800 dark:border-orange-500/40 dark:text-orange-300 lg:h-9" disabled={value.length >= MAX_VOCI} onClick={() => aggiungi(selezionato ?? capitoli.at(-1)?.nome ?? DEFAULT_CAPITOLO)}><Plus className="mr-1 h-4 w-4" />{t("Aggiungi lavorazione")}</Button>
              </div>
            </div>
          )}

          {!capitoli.length && (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-white p-5 text-center">
              <h3 className="text-sm font-semibold">{t("Costruisci il computo")}</h3>
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="outline" className="border-orange-300 text-orange-700 hover:bg-orange-50 hover:text-orange-800" onClick={() => aggiungi(DEFAULT_CAPITOLO)}><Plus className="mr-1 h-4 w-4" />{t("Aggiungi lavorazione")}</Button>
                <Button size="sm" variant="outline" onClick={() => apri()}>{t("Crea il primo capitolo")}</Button>
              </div>
            </div>
          )}

          {!!capitoli.length && (
            <div aria-label={t("Elenco dei capitoli")} className="rounded-lg border bg-white lg:overflow-x-auto">
              <table className="tabella-libera w-full table-fixed border-collapse text-xs max-lg:block lg:min-w-[700px]">
                <colgroup className="max-lg:hidden"><col /><col className="w-[66px]" /><col className="w-[72px]" /><col className="w-[96px]" /><col className="w-[98px]" /><col className="w-[146px]" /></colgroup>
                <thead className="bg-slate-50 text-[11px] font-medium text-slate-500 max-lg:hidden">
                  <tr><th scope="col" className="px-3 py-2 text-left font-medium">{t("Lavorazione")}</th><th scope="col" className="px-2 py-2 text-left font-medium">U.M.</th><th scope="col" className="px-2 py-2 text-right font-medium">{t("Quantità")}</th><th scope="col" className="px-2 py-2 text-right font-medium">{t("Prezzo unit. €")}</th><th scope="col" className="px-2 py-2 text-right font-medium">{t("Importo €")}</th><th scope="col"><span className="sr-only">{t("Azioni della voce")}</span></th></tr>
                </thead>
                {visibili.map((c) => {
                  const contieneAperta = c.righe.some((r) => r.voce.id === aperta);
                  const apertoCapitolo = contieneAperta || !chiusi.has(c.nome);
                  return (
                    <tbody key={c.nome} className="border-t border-slate-200 max-lg:block">
                      <tr className="bg-slate-50/90 max-lg:block">
                        <th colSpan={6} scope="rowgroup" className="px-2 py-1 font-normal max-lg:block">
                          <div className="flex min-h-7 items-center gap-1.5">
                            <button type="button" className="flex h-7 w-6 shrink-0 items-center justify-center rounded hover:bg-slate-200" aria-expanded={apertoCapitolo} aria-label={apertoCapitolo ? t("Comprimi capitolo") : t("Espandi capitolo")} onClick={() => { if (contieneAperta) setAperta(null); setChiusi((prev) => { const next = new Set(prev); if (apertoCapitolo) next.add(c.nome); else next.delete(c.nome); return next; }); }}>
                              {apertoCapitolo ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            </button>
                            <span className="text-[10px] tabular-nums text-slate-400">{String(c.numero).padStart(2, "0")}</span>
                            <h4 className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold" title={c.nome}>{c.nome}</h4>
                            <span className="shrink-0 text-left text-xs font-normal text-slate-500">
                              {c.righe.length} {c.righe.length === 1 ? t("voce") : t("voci")}
                              {c.righe.some(({ voce }) => daPrezzare(voce)) && <span className="ml-1 text-orange-700 dark:text-orange-300">{t("· Parziale")}</span>}
                            </span>
                            <strong className="min-w-[85px] pr-1 text-right text-xs tabular-nums">{formatCurrency(totaleCapitolo(c.righe))}</strong>
                            {conVoci > 1 && !!c.righe.length && <>
                              <Button variant="ghost" size="icon" className="h-9 w-8 shrink-0 text-slate-500 lg:h-6 lg:w-6" title={t("Sposta capitolo su")} aria-label={t("Sposta su il capitolo {nome}", { nome: c.nome })} disabled={c.numero === 1} onClick={() => onChange(spostaCapitolo(value, c.nome, -1))}><ArrowUp className="h-3.5 w-3.5" /></Button>
                              <Button variant="ghost" size="icon" className="h-9 w-8 shrink-0 text-slate-500 lg:h-6 lg:w-6" title={t("Sposta capitolo giù")} aria-label={t("Sposta giù il capitolo {nome}", { nome: c.nome })} disabled={c.numero >= conVoci} onClick={() => onChange(spostaCapitolo(value, c.nome, 1))}><ArrowDown className="h-3.5 w-3.5" /></Button>
                            </>}
                            <Button variant="ghost" size="icon" className="h-9 w-8 shrink-0 text-slate-500 lg:h-6 lg:w-6" title={t("Rinomina capitolo")} aria-label={t("Rinomina capitolo {nome}", { nome: c.nome })} onClick={() => apri(c.nome)}><Pencil className="h-3.5 w-3.5" /></Button>
                            <AlertDialog>
                              <AlertDialogTrigger asChild><Button variant="ghost" size="icon" className="h-9 w-8 shrink-0 text-slate-500 hover:text-red-700 lg:h-6 lg:w-6" title={t("Elimina capitolo")} aria-label={t("Elimina il capitolo «{nome}»", { nome: c.nome })}><Trash2 className="h-3.5 w-3.5" /></Button></AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader><AlertDialogTitle>{t("Elimina il capitolo «{nome}»", { nome: c.nome })}</AlertDialogTitle>
                                  <AlertDialogDescription>{c.righe.length ? t("Verranno rimosse anche le {n} voci.", { n: String(c.righe.length) }) : t("Il capitolo è vuoto.")}</AlertDialogDescription></AlertDialogHeader>
                                <AlertDialogFooter><AlertDialogCancel>{t("Annulla")}</AlertDialogCancel><AlertDialogAction onClick={() => onEliminaCapitolo(c.nome)} className="bg-rose-600 hover:bg-rose-700">{t("Elimina")}</AlertDialogAction></AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        </th>
                      </tr>
                      {apertoCapitolo && (
                        <>
                          {c.righeVisibili.map(({ voce, indice }) => {
                            const eAperta = aperta === voce.id;
                            const posInCap = c.righe.findIndex((r) => r.voce.id === voce.id);
                            const importo = importoRiga(voce);
                            const margine = margineDiRiga(voce, importo);
                            const segni = [voce.opzionale && t("Opzionale · fuori dal totale"), voce.oneri_sicurezza && t("Oneri sicurezza")].filter(Boolean) as string[];
                            return (
                              <Fragment key={voce.id}>
                                <tr id={`progress-row-${voce.id}`} className="group border-t border-slate-100 max-lg:grid max-lg:grid-cols-3 max-lg:items-end max-lg:gap-2 max-lg:p-3 hover:bg-slate-50/60">
                                  <td className="align-middle max-lg:col-span-full lg:py-1 lg:pl-3 lg:pr-1">
                                    <div className="flex min-w-0 items-start gap-2">
                                      <MiniaturaProdotto src={voce.immagine_url} className="mt-0.5 h-6 w-6 shrink-0" />
                                      <span className="w-5 shrink-0 pt-1 text-right text-[10px] tabular-nums text-slate-400">{indice + 1}</span>
                                      <div className="min-w-0 flex-1">
                                        <Textarea ref={voceDaCompilare === voce.id ? descrizioneNuova : undefined} rows={1} maxLength={30000}
                                          aria-label={t("Descrizione lavorazione")} title={voce.descrizione || undefined} placeholder={t("Scrivi la lavorazione")}
                                          className={`${CAMPO_VOCE} min-h-0 resize-none overflow-hidden py-2 leading-5 focus:h-16 focus:overflow-auto lg:py-0.5`}
                                          value={voce.descrizione} onChange={(e) => updateVoce(voce.id, { descrizione: e.target.value })} />
                                        {(descAperta.has(voce.id) || !!voce.descrizione_estesa?.trim()) && (
                                          <Textarea rows={1} maxLength={2000} placeholder={t("Descrizione (facoltativa)")}
                                            className="min-h-0 resize-none overflow-hidden border-none bg-transparent px-0 py-0.5 text-[11px] leading-4 text-slate-500 shadow-none focus-visible:ring-0 focus:h-14 focus:overflow-auto"
                                            value={voce.descrizione_estesa ?? ""} onChange={(e) => updateVoce(voce.id, { descrizione_estesa: e.target.value })} />
                                        )}
                                        {/* Una riga sola sotto la descrizione: ciò che si sa della voce e ciò che si può aggiungere. */}
                                        <div className="flex flex-wrap items-center gap-x-2.5 text-[11px] leading-4 text-slate-500 lg:pl-1.5">
                                          {segni.map((s) => <span key={s} className="font-medium text-slate-600">{s}</span>)}
                                          {voce.ambiente?.trim() && <span className="inline-flex items-center gap-0.5"><MapPin className="h-3 w-3" aria-hidden="true" />{voce.ambiente}</span>}
                                          {voce.fonte && (
                                            <Tooltip>
                                              <TooltipTrigger asChild>
                                                <span className="inline-flex cursor-help items-center gap-0.5"><Tag className="h-3 w-3" aria-hidden="true" />{t("prezzo da")} {voce.fonte}</span>
                                              </TooltipTrigger>
                                              <TooltipContent side="top" className="max-w-[220px] text-xs">{t("Da dove arriva questo prezzo: il listino, il prezzario o la fonte citata quando l'hai scelto o abbinato.")}</TooltipContent>
                                            </Tooltip>
                                          )}
                                          {!(descAperta.has(voce.id) || !!voce.descrizione_estesa?.trim()) && (
                                            <button type="button" className="hover:text-slate-800 hover:underline" onClick={() => setDescAperta((prev) => new Set(prev).add(voce.id))}>{t("+ Descrizione")}</button>
                                          )}
                                          {/* Costi e margine della riga: solo con il permesso. Senza, la riga non li mostra e non li fa scrivere. */}
                                          {conCosti && (
                                            <button type="button" aria-expanded={costoAperto.has(voce.id)} className="inline-flex items-center gap-0.5 hover:text-slate-800"
                                              onClick={() => setCostoAperto((prev) => { const next = new Set(prev); if (next.has(voce.id)) next.delete(voce.id); else next.add(voce.id); return next; })}>
                                              {margine.hasCosto
                                                ? t("Costo unitario {costoUnit} · margine {marginePct}%", { costoUnit: formatCurrency(margine.costoUnit), marginePct: margine.marginePct.toFixed(0) })
                                                : importo !== null && importo > 0 ? t("Aggiungi il costo: serve al margine") : t("Costo")}
                                              <ChevronDown className={cn("h-3 w-3", costoAperto.has(voce.id) && "rotate-180")} aria-hidden="true" />
                                            </button>
                                          )}
                                        </div>
                                        <NotaMisuraPasso2 voce={voce} />
                                        {conCosti && costoAperto.has(voce.id) && (
                                          <div className="my-1 grid grid-cols-2 gap-2 rounded-md bg-muted/50 p-2">
                                            {([["costo_materiali", t("Materiali"), Package], ["costo_manodopera", t("Manodopera"), HardHat]] as const).map(([campo, etichetta, Icona]) => (
                                              <label key={campo} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                                <Icona className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{etichetta}
                                                <span className="grid w-full min-w-0 grid-cols-1"><CampoDecimale className="h-9 w-full px-1.5 text-right text-sm tabular-nums lg:h-7 lg:text-xs" decimaliMinimi={2} value={voce[campo] ?? null} onCommit={(v) => aggiornaCosto(voce, campo, v)} /></span>
                                              </label>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="min-w-0 align-middle lg:p-1">
                                    <span aria-hidden className={ETICHETTA_CAMPO}>U.M.</span>
                                    <Select value={voce.unita_misura} onValueChange={(v) => updateVoce(voce.id, { unita_misura: v })}>
                                      <SelectTrigger aria-label={t("Unità voce {indice}", { indice: String(indice + 1) })} className={`${CAMPO_VOCE} justify-between [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0 [&>svg]:opacity-60`}><SelectValue /></SelectTrigger>
                                      <SelectContent>{unita.map((u) => <SelectItem key={u} value={u} className="text-xs">{u === "corpo" || u === "a corpo" ? t(u) : u}</SelectItem>)}</SelectContent>
                                    </Select>
                                  </td>
                                  <td className="min-w-0 align-middle lg:p-1"><span aria-hidden className={ETICHETTA_CAMPO}>{t("Quantità")}</span><CampoDecimale className={`${CAMPO_VOCE} text-right`} placeholder="—" data-progress-input="quantita" aria-label={t("Quantità {descrizione}", { descrizione: voce.descrizione ?? "" })} value={voce.quantita} onCommit={(v) => updateVoce(voce.id, { quantita: v })} /></td>
                                  <td className="min-w-0 align-middle lg:p-1"><span aria-hidden className={ETICHETTA_CAMPO}>{t("Prezzo €")}</span><CampoDecimale decimaliMinimi={2} data-prezzo-voce data-progress-input="vendita" aria-label={t("Prezzo {descrizione}", { descrizione: voce.descrizione ?? "" })} className={`${CAMPO_VOCE} text-right tabular-nums`} placeholder="—" onKeyDown={prezzoSotto} value={voce.prezzo_unitario ?? null} onCommit={(v) => updateVoce(voce.id, { prezzo_unitario: v })} /></td>
                                  <td className="text-right align-middle tabular-nums lg:px-2 lg:py-1">
                                    <div className="flex flex-col items-end gap-0.5">
                                      {conCosti && showMargine && margine.hasCosto && (
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <Badge variant="outline" className={cn("gap-0.5 text-[10px] tabular-nums", margineTone(margine.marginePct))}>
                                              {formatCurrency(margine.margineEur)} · {margine.marginePct.toFixed(0)}%
                                            </Badge>
                                          </TooltipTrigger>
                                          <TooltipContent side="top" className="text-xs">{t("Margine = ricavo {importo} − costo {costoTot}", { importo: formatCurrency(importo ?? 0), costoTot: formatCurrency(margine.costoTot) })}</TooltipContent>
                                        </Tooltip>
                                      )}
                                      <strong className={`whitespace-nowrap text-sm lg:text-[13px] ${importo === null ? "font-normal text-slate-400" : voce.opzionale ? "font-medium text-slate-500" : "font-semibold text-slate-900"}`}>{importo === null ? "—" : formatCurrency(importo)}</strong>
                                    </div>
                                  </td>
                                  <td className="align-middle max-lg:col-span-2 lg:py-1 lg:pr-1">
                                    <div className="flex flex-wrap items-center justify-end gap-0.5 lg:flex-nowrap">
                                      <Button type="button" variant="ghost" size="sm" className="h-9 gap-1 px-1.5 text-slate-600 lg:h-7 lg:w-7 lg:p-0" aria-expanded={eAperta} title={eAperta ? t("Chiudi dettagli") : t("Apri dettagli")} onClick={() => setAperta(eAperta ? null : voce.id)}>
                                        <ChevronDown className={`h-3.5 w-3.5 ${eAperta ? "rotate-180" : ""}`} />
                                      </Button>
                                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-slate-600 lg:h-7 lg:w-7" title={t("Sposta su")} aria-label={t("Sposta voce su")} disabled={posInCap <= 0} onClick={() => onChange(spostaVoceNelCapitolo(value, voce.id, -1))}><ArrowUp className="h-3.5 w-3.5" /></Button>
                                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-slate-600 lg:h-7 lg:w-7" title={t("Sposta giù")} aria-label={t("Sposta voce giù")} disabled={posInCap >= c.righe.length - 1} onClick={() => onChange(spostaVoceNelCapitolo(value, voce.id, 1))}><ArrowDown className="h-3.5 w-3.5" /></Button>
                                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-slate-600 lg:h-7 lg:w-7" title={t("Duplica")} onClick={() => duplicateVoce(voce.id)}><Copy className="h-3.5 w-3.5" /></Button>
                                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-slate-600 hover:text-red-700 lg:h-7 lg:w-7" title={t("Elimina")} onClick={() => deleteVoce(voce.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                                    </div>
                                  </td>
                                </tr>
                                {eAperta && (
                                  <tr className="max-lg:block">
                                    <td colSpan={6} className="border-y border-orange-200 bg-orange-50/30 p-3 dark:border-orange-500/30 dark:bg-orange-500/5 max-lg:block">
                                      <VoceDettagli voce={voce} onChange={(patch) => updateVoce(voce.id, patch)} idBase={`${prefisso}-voce-${voce.id}`} embedded />
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                          <tr className="border-t border-slate-100 max-lg:block">
                            <td colSpan={6} className="py-0.5 max-lg:block max-lg:px-3 lg:pl-9">
                              <div className="flex flex-wrap items-center gap-1">
                                <Button variant="ghost" size="sm" className="h-10 gap-1 px-1.5 text-xs font-normal text-slate-600 lg:h-6 lg:text-[11px]" disabled={value.length >= MAX_VOCI} onClick={() => aggiungi(c.nome)}><Plus className="h-3 w-3" />{t("Voce libera")}</Button>
                                <Button variant="ghost" size="sm" className="h-10 gap-1 px-1.5 text-xs font-normal text-slate-600 lg:h-6 lg:text-[11px]" disabled={value.length >= MAX_VOCI} onClick={() => setPickerCapitolo(c.nome)}><Search className="h-3 w-3" />{t("Dal listino")}</Button>
                              </div>
                            </td>
                          </tr>
                        </>
                      )}
                    </tbody>
                  );
                })}
              </table>
              {!visibili.length && <p className="p-4 text-xs text-slate-500">{stato === "senza-prezzo" ? t("Nessuna voce senza prezzo.") : t("Nessuna lavorazione trovata.")}</p>}
            </div>
          )}
          {!!capitoli.length && (
            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
              <span>
                {capitoli.length} {capitoli.length === 1 ? t("capitolo") : t("capitoli")} · {value.length} {value.length === 1 ? t("voce") : t("voci")}
                {selezionato || filtro || stato !== "tutte" ? ` · ${visibili.reduce((n, c) => n + c.righeVisibili.length, 0)} ${t("visibili")}` : ""}
              </span>
              <span className="max-lg:hidden">{t("Invio nel prezzo passa alla riga successiva.")}</span>
            </div>
          )}
        </div>
      </div>

      <Dialog open={!!dialog} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        <DialogContent className="max-w-md"><DialogHeader><DialogTitle>{dialog?.originale ? t("Rinomina capitolo") : t("Nuovo capitolo")}</DialogTitle></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); salvaNome(); }} className="space-y-4">
            <div className="space-y-2"><Label htmlFor={`${prefisso}-capitolo-nome`}>{t("Nome del capitolo")}</Label><Input id={`${prefisso}-capitolo-nome`} autoFocus maxLength={300} value={nome} onChange={(e) => setNome(e.target.value)} placeholder={esempio} /></div>
            {errore && <p role="alert" className="text-sm text-red-700">{errore}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setDialog(null)}>{t("Annulla")}</Button><Button type="submit">{dialog?.originale ? t("Salva nome") : t("Crea capitolo")}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      <Selettore open={!!pickerCapitolo} onOpenChange={(open) => { if (!open) setPickerCapitolo(null); }} onPick={handlePick(pickerCapitolo ?? DEFAULT_CAPITOLO)} vociPresenti={value.map((v) => v.descrizione)} targetCapitolo={pickerCapitolo ?? DEFAULT_CAPITOLO} />
    </section>
  );
}
