/**
 * Tabella a capitoli per il computo Ristrutturazione — stessa impostazione del Computo
 * metrico (`ComputoCapitoli.tsx`: indice capitoli a sinistra, ricerca, filtri,
 * tabella con descrizione/U.M./quantità/prezzo/importo editabili in riga),
 * riscritta per `RstComputoVoce[]` (righe DB numeriche) invece di `VoceEditor[]`
 * (bozza JSON del Computo marketing): i due modelli dati sono incompatibili,
 * quindi la struttura si duplica qui invece di generalizzare il file condiviso.
 *
 * Il pannello "Dettagli" per voce è quello già comune agli otto preventivatori
 * edili (`VoceDettagli`): non si duplica, si richiama così com'è.
 */
import { NotaMisuraPasso2 } from "@/components/preventivatore/MisurePasso2";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp, Copy, HardHat, Package, Pencil, Plus, Search, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { calcRigaImporto } from "@/lib/ristrutturazione/calcoli";
import { aggiornaProgressioneDaValore } from "@/lib/preventivi/progressioneVoce";
import { VoceDettagli } from "@/components/computo/VoceDettagli";
import { MiniaturaProdotto } from "@/components/preventivatore/MiniaturaProdotto";
import type { RstComputoVoce } from "@/types/ristrutturazione";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useDatoRichiestoInTabella } from "@/hooks/useCompletamentoProgressivo";

/** Classe colore del badge margine per fascia % (rosso < 15, ambra < 30, verde). */
function margineTone(pct: number): string {
  if (pct < 15) return "border-rose-200 bg-rose-50 text-rose-700";
  if (pct < 30) return "border-amber-200 bg-amber-50 text-amber-700";
  return "border-emerald-200 bg-emerald-50 text-emerald-700";
}

/** Costo, margine e quota materiali/manodopera di una riga (stessa formula di prima della riscrittura). */
function margineDiRiga(voce: RstComputoVoce, importo: number | null) {
  const costoUnit = Math.max(0, voce.costo_materiali ?? 0) + Math.max(0, voce.costo_manodopera ?? 0);
  const costoTot = costoUnit * (voce.progressione_dati?.basePrezzo === "corpo" ? 1 : Math.max(0, voce.quantita));
  const margineEur = (importo ?? 0) - costoTot;
  const marginePct = importo && importo > 0 ? (margineEur / importo) * 100 : 0;
  const matQuota = costoUnit > 0 ? Math.round(((voce.costo_materiali ?? 0) / costoUnit) * 100) : 0;
  const hasCosto = importo !== null && costoUnit > 0 && (!voce.progressione_dati?.costo || voce.progressione_dati.costo.stato === "confermato");
  return { costoUnit, costoTot, margineEur, marginePct, matQuota, hasCosto };
}

const CAPITOLI_FREQUENTI = ["Demolizioni", "Opere murarie", "Impianto idraulico", "Impianto elettrico", "Infissi e serramenti", "Pavimenti e rivestimenti", "Tinteggiature e finiture", "Pulizia finale"];
const UM_OPTIONS: RstComputoVoce["unita_misura"][] = ["mq", "mc", "ml", "cad", "corpo", "kg", "h", "a corpo"];
const DEFAULT_CAPITOLO = "Generale";
const MAX_VOCI = 5000;
const MAX_CAPITOLI = 200;
const ETICHETTA_CAMPO = "mb-1 block text-xs font-medium text-slate-600 lg:hidden";
const CAMPO_VOCE = "h-10 w-full min-w-0 bg-white px-2 text-base shadow-none focus:border-blue-400 lg:h-7 lg:border-transparent lg:bg-transparent lg:px-1.5 lg:text-[13px] lg:hover:border-slate-200 lg:focus:bg-white";

const parseNumero = (raw: string): number | null => {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/**
 * Input numerico con virgola decimale italiana. Un campo controllato che tenesse solo il
 * valore numerico perderebbe la virgola appena digitata: "12," viene interpretato come 12,
 * il campo si rimette a mostrare "12" e il tasto successivo si attacca diventando "125"
 * invece di "12,5". Qui il testo digitato resta quello dell'utente finché il valore esterno
 * non cambia per un motivo diverso dalla digitazione (annulla, «Usa come quantità», ecc.).
 */
function CampoDecimale({ valore, onValore, className, ...props }: { valore: number | null; onValore: (v: number | null) => void } & Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "inputMode">) {
  const [testo, setTesto] = useState(() => (valore == null ? "" : String(valore).replace(".", ",")));
  const [valorePrecedente, setValorePrecedente] = useState(valore);
  if (valore !== valorePrecedente) {
    setValorePrecedente(valore);
    if (parseNumero(testo) !== valore) setTesto(valore == null ? "" : String(valore).replace(".", ","));
  }
  return <Input {...props} inputMode="decimal" className={className} value={testo} onChange={(e) => { setTesto(e.target.value); onValore(parseNumero(e.target.value)); }} />;
}

interface Props {
  value: RstComputoVoce[];
  onChange: (voci: RstComputoVoce[]) => void;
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

export default function ComputoCapitoliRistrutturazione({ value, onChange, emptyCapitoli, onCapitoli, onRename, onEliminaCapitolo, onAdd, progettoId, companyId, conCosti, showMargine }: Props) {
  const t = useT();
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
    const gruppi = new Map<string, { voce: RstComputoVoce; indice: number }[]>();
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
    if (!prossimo) { setErrore("Inserisci il nome del capitolo."); return; }
    if (capitoli.some((c) => c.nome.toLocaleLowerCase("it") === prossimo.toLocaleLowerCase("it") && c.nome !== dialog?.originale)) { setErrore("Questo capitolo esiste già."); return; }
    if (dialog?.originale) onRename(dialog.originale, prossimo);
    else onCapitoli([...emptyCapitoli, prossimo]);
    setCapitoloScelto(null); setDialog(null);
  };

  const daPrezzare = (v: RstComputoVoce) => !v.prezzo_unitario || v.prezzo_unitario <= 0;
  const totaleCapitolo = (righe: { voce: RstComputoVoce }[]) => righe.reduce((s, { voce: v }) => s + (v.opzionale ? 0 : calcRigaImporto(v) ?? 0), 0);
  const filtro = ricerca.trim().toLocaleLowerCase("it");
  const selezionato = capitoli.some((c) => c.nome === capitoloScelto) ? capitoloScelto : null;

  const visibili = capitoli.map((c, indice) => ({
    ...c,
    numero: indice + 1,
    righeVisibili: c.righe.filter(({ voce }) => {
      if (voce.id === aperta) return true;
      const corrisponde = !filtro || c.nome.toLocaleLowerCase("it").includes(filtro) || voce.descrizione.toLocaleLowerCase("it").includes(filtro);
      return corrisponde && (stato === "tutte" || (stato === "senza-prezzo" ? daPrezzare(voce) : (voce.misure?.length ?? 0) > 0));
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

  const updateVoce = (id: string, patch: Partial<RstComputoVoce>) => {
    onChange(value.map((v) => {
      if (v.id !== id) return v;
      const next = { ...v, ...patch };
      if ("quantita" in patch) next.progressione_dati = aggiornaProgressioneDaValore(next.progressione_dati, "quantita", patch.quantita);
      if ("prezzo_unitario" in patch) next.progressione_dati = aggiornaProgressioneDaValore(next.progressione_dati, "vendita", patch.prezzo_unitario);
      return next;
    }));
  };
  const deleteVoce = (id: string) => onChange(value.filter((v) => v.id !== id).map((v, i) => ({ ...v, ordine: i })));
  const spostaVoce = (righeCapitolo: { voce: RstComputoVoce; indice: number }[], posizione: number, delta: number) => {
    const target = posizione + delta;
    if (target < 0 || target >= righeCapitolo.length) return;
    const i = righeCapitolo[posizione].indice, j = righeCapitolo[target].indice;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const duplicateVoce = (id: string) => {
    const idx = value.findIndex((v) => v.id === id);
    if (idx < 0) return;
    const orig = value[idx];
    const copy: RstComputoVoce = { ...orig, id: crypto.randomUUID(), ordine: idx + 1 };
    const next = [...value];
    next.splice(idx + 1, 0, copy);
    onChange(next.map((v, i) => ({ ...v, ordine: i })));
  };
  const handlePick = (capitolo: string) => (scelte: PickedVoce[]) => {
    const nuove = scelte.map((picked, n) => pickedToComputoVoce(picked, { progetto_id: progettoId, company_id: companyId, capitolo_nome: capitolo, ordine: value.length + n }));
    onChange([...value, ...nuove]);
    setPickerCapitolo(null);
  };


  return (
    <section aria-label={t("Capitoli del computo")} className="min-w-0">
      <div className="grid min-w-0 items-start gap-2 xl:grid-cols-[170px_minmax(0,1fr)]">
        {!!capitoli.length && (
          <nav aria-label={t("Indice dei capitoli")} className="hidden overflow-hidden rounded-lg border bg-white p-1 xl:sticky xl:top-24 xl:block">
            <button type="button" aria-current={!selezionato ? "page" : undefined} onClick={() => scegliCapitolo(null)} className={`flex w-full items-center justify-between gap-1 rounded px-2 py-2 text-left text-xs ${!selezionato ? "bg-slate-100 font-semibold text-slate-950" : "text-slate-600 hover:bg-slate-50"}`}>
              <span>{t("Tutti i capitoli")}</span><span className="font-normal tabular-nums text-muted-foreground">{value.length}</span>
            </button>
            <div className="max-h-[calc(100dvh-22rem)] overflow-y-auto">
              {capitoli.map((c, n) => (
                <button key={c.nome} type="button" aria-current={selezionato === c.nome ? "page" : undefined} onClick={() => scegliCapitolo(c.nome)} className={`flex w-full items-start gap-2 rounded px-2 py-2 text-left ${selezionato === c.nome ? "bg-blue-50 text-blue-950" : "hover:bg-slate-50"}`}>
                  <span className="pt-0.5 text-[10px] tabular-nums text-slate-400">{String(n + 1).padStart(2, "0")}</span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[11px] font-medium leading-4" title={c.nome}>{c.nome}</span>
                    <span className="mt-0.5 block text-[10px] tabular-nums text-muted-foreground">{c.righe.length} {c.righe.length === 1 ? t("voce") : t("voci")} · {formatCurrency(totaleCapitolo(c.righe))}</span>
                  </span>
                </button>
              ))}
            </div>
          </nav>
        )}
        <div className={`min-w-0 space-y-2 ${!capitoli.length ? "xl:col-span-2" : ""}`}>
          {!!capitoli.length && (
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
          <div className="flex flex-wrap items-center gap-2">
            {!!value.length && (
              <div className="relative min-w-0 flex-1 max-lg:basis-full">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input type="search" aria-label={t("Cerca lavorazioni")} placeholder={t("Cerca una lavorazione")} className="h-10 bg-white pl-8 text-base lg:h-9 lg:text-sm" value={ricerca} onChange={(e) => setRicerca(e.target.value)} />
              </div>
            )}
            {!!capitoli.length && (
              <Button size="sm" disabled={value.length >= MAX_VOCI} onClick={() => {
                const cap = selezionato ?? capitoli[0]?.nome ?? DEFAULT_CAPITOLO;
                setVoceDaCompilare(onAdd(cap) ?? null);
              }}><Plus className="mr-1.5 h-4 w-4" />{t("Aggiungi lavorazione")}</Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {!!value.length && (
              <div role="group" aria-label={t("Filtra lavorazioni")} className="flex flex-wrap items-center gap-0.5">
                {([["tutte", "Tutte", null], ["senza-prezzo", "Da prezzare", value.filter(daPrezzare).length], ["con-misure", "Con misure", value.filter((v) => (v.misure?.length ?? 0) > 0).length]] as const).map(([id, label, count]) => (
                  <button key={id} type="button" aria-pressed={stato === id} onClick={() => setStato(id)} className={`inline-flex h-8 items-center gap-1.5 rounded px-2 text-xs ${stato === id ? "font-medium border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "text-slate-600 hover:bg-slate-100"}`}>
                    {label}{count != null && <span className={stato === id ? "text-current" : "text-slate-400"}>{count}</span>}
                  </button>
                ))}
              </div>
            )}
            {!!capitoli.length && <Button variant="ghost" size="icon" className="h-8 w-8" title={chiusi.size ? t("Espandi tutti i capitoli") : t("Comprimi tutti i capitoli")} onClick={() => setChiusi(chiusi.size ? new Set() : new Set(capitoli.map((c) => c.nome)))}>{chiusi.size ? <ChevronsDown className="h-3.5 w-3.5" /> : <ChevronsUp className="h-3.5 w-3.5" />}</Button>}
            {!!capitoli.length && <Button variant="outline" size="sm" className="h-8 gap-1 px-2 text-xs" disabled={capitoli.length >= MAX_CAPITOLI} onClick={() => apri()}><Plus className="h-3.5 w-3.5" />{t("Aggiungi capitolo")}</Button>}
            {!!capitoli.length && (
              <Select value="" disabled={capitoli.length >= MAX_CAPITOLI} onValueChange={(v) => {
                if (!v || capitoli.some((c) => c.nome.toLocaleLowerCase("it") === v.toLocaleLowerCase("it"))) return;
                onCapitoli([...emptyCapitoli, v]);
              }}>
                <SelectTrigger aria-label={t("Capitoli frequenti")} className="h-8 w-36 bg-white text-xs"><SelectValue placeholder={t("Capitolo rapido")} /></SelectTrigger>
                <SelectContent>{CAPITOLI_FREQUENTI.map((n) => <SelectItem key={n} value={n} disabled={capitoli.some((c) => c.nome.toLocaleLowerCase("it") === n.toLocaleLowerCase("it"))}>{n}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </div>

          {!capitoli.length && (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-white p-5 text-center">
              <h3 className="text-sm font-semibold">{t("Costruisci il computo")}</h3>
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" onClick={() => setVoceDaCompilare(onAdd(DEFAULT_CAPITOLO) ?? null)}><Plus className="mr-1 h-4 w-4" />{t("Aggiungi lavorazione")}</Button>
                <Button size="sm" variant="outline" onClick={() => apri()}>{t("Crea il primo capitolo")}</Button>
              </div>
            </div>
          )}

          {!!capitoli.length && (
            <div aria-label={t("Elenco dei capitoli")} className="rounded-lg border bg-white lg:overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-xs max-lg:block lg:min-w-[860px]">
                <colgroup className="max-lg:hidden"><col /><col className="w-[76px]" /><col className="w-[76px]" /><col className="w-[96px]" /><col className="w-[130px]" /><col className="w-[176px]" /></colgroup>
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
                              {c.righe.some(({ voce }) => daPrezzare(voce)) && <span className="ml-1 text-amber-700">{t("· Parziale")}</span>}
                            </span>
                            <strong className="min-w-[85px] pr-1 text-right text-xs tabular-nums">{formatCurrency(totaleCapitolo(c.righe))}</strong>
                            <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 text-slate-500" title={t("Rinomina capitolo")} aria-label={t("Rinomina capitolo {nome}", { nome: c.nome })} onClick={() => apri(c.nome)}><Pencil className="h-3.5 w-3.5" /></Button>
                            <AlertDialog>
                              <AlertDialogTrigger asChild><Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 text-slate-500 hover:text-red-700" title={t("Elimina capitolo")}><Trash2 className="h-3.5 w-3.5" /></Button></AlertDialogTrigger>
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
                            const importo = calcRigaImporto(voce);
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
                                        {(!!segni.length || !!voce.fonte || !(descAperta.has(voce.id) || !!voce.descrizione_estesa?.trim())) && (
                                          <div className="flex flex-wrap items-center gap-x-2 text-[10px] leading-4 text-slate-500">
                                            {segni.map((s) => <span key={s} className={s.startsWith("Opzionale") ? "text-blue-700" : "font-mono"}>{s}</span>)}
                                            {voce.fonte && (
                                              <Tooltip>
                                                <TooltipTrigger asChild>
                                                  <span className="inline-flex cursor-help items-center gap-0.5 text-slate-400">
                                                    <Tag className="h-2.5 w-2.5" />
                                                    {t("prezzo da")} {voce.fonte}
                                                  </span>
                                                </TooltipTrigger>
                                                <TooltipContent side="top" className="max-w-[220px] text-xs">{t("Da dove arriva questo prezzo: il listino, il prezzario o la fonte citata quando l'hai scelto o abbinato.")}</TooltipContent>
                                              </Tooltip>
                                            )}
                                            {!(descAperta.has(voce.id) || !!voce.descrizione_estesa?.trim()) && (
                                              <button type="button" className="text-slate-400 hover:text-slate-600 hover:underline" onClick={() => setDescAperta((prev) => new Set(prev).add(voce.id))}>
                                                {t("+ Descrizione")}
                                              </button>
                                            )}
                                          </div>
                                        )}
                                        <NotaMisuraPasso2 voce={voce} />
                                        {/* Il riquadro «Dettagli voce» resta per tutti (ambiente): i costi, dentro, solo con il permesso. */}
                                        <Collapsible open={costoAperto.has(voce.id)} onOpenChange={(open) => setCostoAperto((prev) => { const next = new Set(prev); if (open) next.add(voce.id); else next.delete(voce.id); return next; })}>
                                          <CollapsibleTrigger asChild>
                                            <button type="button" className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground">
                                              <ChevronDown className={cn("h-3 w-3 transition-transform", costoAperto.has(voce.id) && "rotate-180")} />
                                              {conCosti && margine.hasCosto
                                                ? t("Costo unitario {costoUnit} · margine {marginePct}%", { costoUnit: formatCurrency(margine.costoUnit), marginePct: margine.marginePct.toFixed(0) })
                                                : conCosti && importo !== null && importo > 0
                                                  ? t("Dettagli voce · aggiungi il costo: serve al margine")
                                                  : t("Dettagli voce")}
                                              {voce.ambiente ? ` · 📍 ${voce.ambiente}` : ""}
                                            </button>
                                          </CollapsibleTrigger>
                                          <CollapsibleContent>
                                            {conCosti && (
                                              <div className="mt-1 space-y-1.5 rounded-lg bg-muted/40 p-2">
                                                {margine.hasCosto && (
                                                  <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                                                    <div className="bg-sky-400" style={{ width: `${margine.matQuota}%` }} title={t("Materiali")} />
                                                    <div className="bg-violet-400" style={{ width: `${100 - margine.matQuota}%` }} title={t("Manodopera")} />
                                                  </div>
                                                )}
                                                <div className="grid grid-cols-2 gap-2">
                                                  <label className="flex items-center gap-1.5 text-[11px]">
                                                    <Package className="h-3 w-3 text-sky-500" />
                                                    <span className="text-muted-foreground">{t("Materiali")}</span>
                                                    <CampoDecimale className="h-6 w-full px-1.5 text-right text-[11px] tabular-nums" valore={voce.costo_materiali ?? null} onValore={(v) => updateVoce(voce.id, { costo_materiali: v ?? 0 })} />
                                                  </label>
                                                  <label className="flex items-center gap-1.5 text-[11px]">
                                                    <HardHat className="h-3 w-3 text-violet-500" />
                                                    <span className="text-muted-foreground">{t("Manodopera")}</span>
                                                    <CampoDecimale className="h-6 w-full px-1.5 text-right text-[11px] tabular-nums" valore={voce.costo_manodopera ?? null} onValore={(v) => updateVoce(voce.id, { costo_manodopera: v ?? 0 })} />
                                                  </label>
                                                </div>
                                              </div>
                                            )}
                                          </CollapsibleContent>
                                        </Collapsible>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="min-w-0 align-middle lg:p-1">
                                    <span aria-hidden className={ETICHETTA_CAMPO}>U.M.</span>
                                    <Select value={voce.unita_misura} onValueChange={(v) => updateVoce(voce.id, { unita_misura: v as RstComputoVoce["unita_misura"] })}>
                                      <SelectTrigger aria-label={t("Unità voce {indice}", { indice: String(indice + 1) })} className={`${CAMPO_VOCE} justify-between [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0 [&>svg]:opacity-60`}><SelectValue /></SelectTrigger>
                                      <SelectContent>{UM_OPTIONS.map((u) => <SelectItem key={u} value={u} className="text-xs">{u === "corpo" || u === "a corpo" ? t(u) : u}</SelectItem>)}</SelectContent>
                                    </Select>
                                  </td>
                                  <td className="min-w-0 align-middle lg:p-1"><span aria-hidden className={ETICHETTA_CAMPO}>{t("Quantità")}</span><CampoDecimale className={`${CAMPO_VOCE} text-right`} placeholder="—" data-progress-input="quantita" aria-label={t("Quantità {descrizione}", { descrizione: voce.descrizione ?? "" })} valore={voce.quantita} onValore={(v) => updateVoce(voce.id, { quantita: v })} /></td>
                                  <td className="min-w-0 align-middle lg:p-1"><span aria-hidden className={ETICHETTA_CAMPO}>{t("Prezzo €")}</span><CampoDecimale data-prezzo-voce data-progress-input="vendita" aria-label={t("Prezzo {descrizione}", { descrizione: voce.descrizione ?? "" })} className={`${CAMPO_VOCE} text-right tabular-nums`} placeholder="—" onKeyDown={prezzoSotto} valore={voce.prezzo_unitario ?? null} onValore={(v) => updateVoce(voce.id, { prezzo_unitario: v })} /></td>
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
                                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-slate-600 lg:h-7 lg:w-7" title={t("Sposta su")} aria-label={t("Sposta voce su")} disabled={posInCap <= 0} onClick={() => spostaVoce(c.righe, posInCap, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-slate-600 lg:h-7 lg:w-7" title={t("Sposta giù")} aria-label={t("Sposta voce giù")} disabled={posInCap >= c.righe.length - 1} onClick={() => spostaVoce(c.righe, posInCap, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-slate-600 lg:h-7 lg:w-7" title={t("Duplica")} onClick={() => duplicateVoce(voce.id)}><Copy className="h-3.5 w-3.5" /></Button>
                                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-slate-600 hover:text-red-700 lg:h-7 lg:w-7" title={t("Elimina")} onClick={() => deleteVoce(voce.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                                    </div>
                                  </td>
                                </tr>
                                {eAperta && (
                                  <tr className="max-lg:block">
                                    <td colSpan={6} className="border-y border-blue-200 bg-blue-50/30 p-3 max-lg:block">
                                      <VoceDettagli voce={voce} onChange={(patch) => updateVoce(voce.id, patch)} idBase={`rst-voce-${voce.id}`} embedded />
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                          <tr className="border-t border-slate-100 max-lg:block">
                            <td colSpan={6} className="py-0.5 max-lg:block max-lg:px-3 lg:pl-9">
                              <div className="flex flex-wrap items-center gap-1">
                                <Button variant="ghost" size="sm" className="h-10 gap-1 px-1.5 text-xs font-normal text-slate-600 lg:h-6 lg:text-[11px]" disabled={value.length >= MAX_VOCI} onClick={() => setVoceDaCompilare(onAdd(c.nome) ?? null)}><Plus className="h-3 w-3" />{t("Voce libera")}</Button>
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
            <div className="space-y-2"><Label htmlFor="rst-capitolo-nome">{t("Nome del capitolo")}</Label><Input id="rst-capitolo-nome" autoFocus maxLength={300} value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t("Es. Demolizioni")} /></div>
            {errore && <p role="alert" className="text-sm text-red-700">{errore}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setDialog(null)}>{t("Annulla")}</Button><Button type="submit">{dialog?.originale ? t("Salva nome") : t("Crea capitolo")}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      <AddVocePicker open={!!pickerCapitolo} onOpenChange={(open) => { if (!open) setPickerCapitolo(null); }} onPick={handlePick(pickerCapitolo ?? DEFAULT_CAPITOLO)} vociPresenti={value.map((v) => v.descrizione)} targetCapitolo={pickerCapitolo ?? DEFAULT_CAPITOLO} />
    </section>
  );
}
