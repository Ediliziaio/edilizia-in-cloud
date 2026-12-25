import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Calculator, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp, ListChecks, Pencil, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { calcolaVoceVeloce } from "@/lib/computo/calcoloVeloce";
import type { VoceEditor } from "@/lib/computo/editorNativo";
import { CAPITOLO_BASE, MAX_VOCI_COMPUTO, capitoloDi, percorsoVoce, senzaPrezzo, type AzioneInBlocco } from "@/lib/computo/modificheVoci";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ColonnaCapitoli } from "./ColonnaCapitoli";
import { ModificaInBlocco } from "./ModificaInBlocco";
import { RigaVoce, type AzioniRiga } from "./RigaVoce";

const capitoliFrequenti = ["Demolizioni e rimozioni", "Opere murarie", "Impianti elettrici", "Impianti idraulici", "Pavimenti e rivestimenti", "Serramenti", "Tinteggiature", "Sicurezza"];
/** Oltre, il computo si apre dall'elenco dei capitoli. */
const VOCI_TUTTE_APERTE = 60;
/** Quante righe si disegnano in una volta: mille righe insieme bloccano la pagina per due secondi. */
const RIGHE_PER_VOLTA = 200;

/**
 * Tabella a capitoli con descrizione, unità, quantità e prezzo modificabili nella riga.
 * Misure e dettagli si aprono sotto la voce.
 * Le voci senza prezzo si preparano e si salvano
 * normalmente, con un filtro per ritrovarle. Invio nel prezzo passa alla riga dopo.
 */
export default function ComputoCapitoli({ voci, capitoliVuoti, aperta, onApri, onAdd, onCapitoli, onRename, onListino, onModifica, onEliminaCapitolo, onScarta, onBlocco, ivaPreventivo, vediCosti = false, renderDettaglio, listinoNellaBarra = false, indiceLaterale = true, onAttiva, onStima, onSilvio, vociAggiornateDaSilvio }: {
  voci: VoceEditor[]; capitoliVuoti: string[];
  /** La voce aperta, se ce n'è una. */
  aperta?: string; onApri: (id: string | null) => void;
  /** Con `dopo` la voce nasce sotto quella, nello stesso sottocapitolo. */
  onAdd: (capitolo: string, dopo?: string) => string | undefined; onCapitoli: (nomi: string[]) => void;
  onRename: (prima: string, dopo: string) => void; onListino?: (capitolo?: string) => void;
  /** Campi modificati direttamente nella riga. */
  onModifica: (id: string, patch: Partial<VoceEditor>) => void;
  /** Toglie il capitolo e le sue voci (si torna indietro con «Annulla ultima modifica»). */
  onEliminaCapitolo: (nome: string) => void;
  /** Toglie una voce appena aggiunta e rimasta vuota. */
  onScarta?: (id: string) => void;
  /** Modifiche su più voci insieme; senza, il comando «Scegli voci» non c'è. */
  onBlocco?: (scelte: ReadonlySet<string>, azione: AzioneInBlocco) => void;
  /** L'aliquota del preventivo, solo quando l'IVA si applica. */
  ivaPreventivo?: string; vediCosti?: boolean;
  /** L'editor completo della voce aperta, disegnato dentro la sua scheda. */
  renderDettaglio?: (voce: VoceEditor, indice: number) => ReactNode;
  indiceLaterale?: boolean; listinoNellaBarra?: boolean;
  /** Seleziona la voce nel PDF anche scrivendo nei campi rapidi, senza aprire i dettagli. */
  onAttiva?: (id: string) => void;
  onStima?: (id: string) => void;
  onSilvio?: (capitolo: string) => void;
  vociAggiornateDaSilvio?: ReadonlySet<string>;
}) {
  const t = useT();
  const radice = useRef<HTMLElement>(null);
  const [ricerca, setRicerca] = useState("");
  const [capitoloScelto, setCapitoloScelto] = useState<string | null>(null);
  const [sottoScelto, setSottoScelto] = useState<string | null>(null);
  const [stato, setStato] = useState<"tutte" | "da-prezzare" | "con-misure">("tutte");
  const [misureAperte, setMisureAperte] = useState<Set<string>>(() => new Set());
  const [rigaAttiva, setRigaAttiva] = useState<string | null>(null);
  const [voceDaCompilare, setVoceDaCompilare] = useState<string | null>(null);
  const [daRaggiungere, setDaRaggiungere] = useState<{ id: string; alCentro: boolean } | null>(null);
  const [scelte, setScelte] = useState<ReadonlySet<string> | null>(null);
  const ultimaSpunta = useRef<string | null>(null);
  /** Righe in più chieste con «Mostra altre», capitolo per capitolo. */
  const [righeInPiu, setRigheInPiu] = useState<Record<string, number>>({});
  const [chiusi, setChiusi] = useState<Set<string>>(() => new Set(voci.length > VOCI_TUTTE_APERTE ? [...voci.map(capitoloDi), ...capitoliVuoti] : []));
  const conteggioPrecedente = useRef(voci.length);
  const [dialog, setDialog] = useState<{ originale?: string } | null>(null);
  const [daEliminare, setDaEliminare] = useState<{ nome: string; voci: number } | null>(null);
  const [nome, setNome] = useState("");
  const [errore, setErrore] = useState("");
  const capitoli = useMemo(() => {
    const gruppi = new Map<string, { voce: VoceEditor; indice: number; calcolo: ReturnType<typeof calcolaVoceVeloce> }[]>();
    voci.forEach((voce, indice) => {
      const nome = capitoloDi(voce);
      if (!gruppi.has(nome)) gruppi.set(nome, []);
      gruppi.get(nome)!.push({ voce, indice, calcolo: calcolaVoceVeloce(voce) });
    });
    for (const nome of capitoliVuoti) if (!gruppi.has(nome)) gruppi.set(nome, []);
    return [...gruppi].map(([nome, righe]) => {
      const sotto = new Map<string, { nome: string; voci: number; importo: number }>();
      let totale = 0, daCompletare = 0;
      for (const { voce, calcolo } of righe) {
        const importo = calcolo.errori.length || voce.opzionale ? 0 : calcolo.importo ?? 0;
        totale += importo; if (calcolo.errori.length) daCompletare++;
        const percorso = percorsoVoce(voce);
        if (!percorso) continue;
        const s = sotto.get(percorso) ?? { nome: percorso, voci: 0, importo: 0 };
        s.voci++; s.importo += importo; sotto.set(percorso, s);
      }
      return { nome, righe, totale, daCompletare, sotto: [...sotto.values()] };
    });
  }, [voci, capitoliVuoti]);
  // Un computo importato con centinaia di voci si apre dall'indice dei capitoli,
  // senza costringere a scorrere tutte le lavorazioni del primo capitolo.
  useEffect(() => {
    const aggiuntaManuale = voci.some(v => v.id === voceDaCompilare);
    if (conteggioPrecedente.current <= VOCI_TUTTE_APERTE && voci.length > VOCI_TUTTE_APERTE && !aggiuntaManuale) setChiusi(new Set(capitoli.map(c => c.nome)));
    conteggioPrecedente.current = voci.length;
  }, [voci, capitoli, voceDaCompilare]);
  useLayoutEffect(() => {
    if (!daRaggiungere) return;
    const riga = [...(radice.current?.querySelectorAll<HTMLElement>("tr[data-voce]") ?? [])].find(r => r.dataset.voce === daRaggiungere.id);
    riga?.querySelector<HTMLTextAreaElement>('textarea[data-campo="descrizione"]')?.focus({ preventScroll: daRaggiungere.alCentro });
    riga?.scrollIntoView?.({ block: daRaggiungere.alCentro ? "center" : "nearest" });
  }, [daRaggiungere]);
  const capitoloAperto = capitoloDi(voci.find(v => v.id === aperta) ?? { capitolo: "" });
  useEffect(() => {
    if (!aperta) return;
    const frame = requestAnimationFrame(() => document.getElementById(`computo-dettaglio-${aperta}`)?.scrollIntoView?.({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [aperta, capitoloAperto]);
  const espandi = (nome: string) => setChiusi(prev => { if (!prev.has(nome)) return prev; const next = new Set(prev); next.delete(nome); return next; });
  const apri = (originale?: string) => { setNome(originale ?? ""); setErrore(""); setDialog({ originale }); };
  const salvaNome = () => {
    const prossimo = nome.trim();
    if (!prossimo) { setErrore("Inserisci il nome del capitolo."); return; }
    if (capitoli.some(c => c.nome.toLocaleLowerCase("it") === prossimo.toLocaleLowerCase("it") && c.nome !== dialog?.originale)) { setErrore("Questo capitolo esiste già. Scegli un nome diverso."); return; }
    if (dialog?.originale) onRename(dialog.originale, prossimo);
    else onCapitoli([...capitoliVuoti, prossimo]);
    setCapitoloScelto(null); setSottoScelto(null); setRicerca(""); espandi(prossimo);
    setDialog(null);
  };
  const elimina = (nomeCapitolo: string, quante: number) => {
    if (quante) setDaEliminare({ nome: nomeCapitolo, voci: quante });
    else onEliminaCapitolo(nomeCapitolo);
  };
  const filtro = ricerca.trim().toLocaleLowerCase("it");
  const selezionato = (!aperta || capitoloScelto === capitoloAperto) && capitoli.some(c => c.nome === capitoloScelto) ? capitoloScelto : null;
  const sotto = selezionato && capitoli.find(c => c.nome === selezionato)?.sotto.some(s => s.nome === sottoScelto) ? sottoScelto : null;
  const corrisponde = (capitolo: string, voce: VoceEditor) =>
    (!filtro || capitolo.toLocaleLowerCase("it").includes(filtro) || `${voce.descrizione} ${voce.tariffa}`.toLocaleLowerCase("it").includes(filtro))
    && (stato === "tutte" || (stato === "da-prezzare" ? senzaPrezzo(voce) : voce.misure.length > 0));
  /** Righe che si vedono comunque: quella aperta, quella dove si scrive, quella appena aggiunta o cercata. */
  const sempreVisibile = (id: string) => id === aperta || id === rigaAttiva || id === voceDaCompilare || id === daRaggiungere?.id || !!vociAggiornateDaSilvio?.has(id);
  const visibili = capitoli.map((c, indice) => ({
    ...c, numero: indice + 1,
    haAggiornamenti: c.righe.some(r => vociAggiornateDaSilvio?.has(r.voce.id)),
    righeVisibili: c.righe.filter(({ voce }) => {
      if (voce.id === aperta || voce.id === rigaAttiva || voce.id === voceDaCompilare || vociAggiornateDaSilvio?.has(voce.id)) return true;
      return corrisponde(c.nome, voce) && (!sotto || percorsoVoce(voce) === sotto);
    }),
  })).filter(c => c.haAggiornamenti || (!selezionato || c.nome === selezionato) && ((!filtro && stato === "tutte") || c.righeVisibili.length || (stato === "tutte" && c.nome.toLocaleLowerCase("it").includes(filtro))));
  const primaAggiornata = visibili.find(c => c.haAggiornamenti)?.righeVisibili.find(r => vociAggiornateDaSilvio?.has(r.voce.id))?.voce.id;
  useEffect(() => {
    if (!primaAggiornata) return;
    const frame = requestAnimationFrame(() => radice.current?.querySelector("[data-prima-aggiornata]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [primaAggiornata]);
  const scegliCapitolo = (nome: string | null) => { onApri(null); setCapitoloScelto(nome); setSottoScelto(null); setRicerca(""); setStato("tutte"); if (nome) espandi(nome); };
  /** Dalla ricerca alla voce: si torna al computo intero, aperto su quel capitolo e col cursore sulla riga. */
  const vaiAllaVoce = (id: string) => {
    const voce = voci.find(v => v.id === id); if (!voce) return;
    const suo = capitoloDi(voce);
    onApri(null); setRicerca(""); setStato("tutte"); setSottoScelto(null); espandi(suo);
    setCapitoloScelto(voci.length > VOCI_TUTTE_APERTE ? suo : null);
    setDaRaggiungere({ id, alCentro: true });
  };
  const nuovaVoce = (nome: string, dopo?: string) => {
    const id = onAdd(nome, dopo);
    if (!id) return;
    espandi(nome);
    setVoceDaCompilare(id); setDaRaggiungere({ id, alCentro: false });
  };
  const nuoveVoci = (nome: string, listino = false) => {
    setRicerca(""); setStato("tutte");
    if (listino) { onListino?.(nome); return; }
    nuovaVoce(nome, sotto ? voci.filter(v => capitoloDi(v) === nome && percorsoVoce(v) === sotto).at(-1)?.id : undefined);
  };
  const ordineVisibile = visibili.flatMap(c => c.righeVisibili.map(r => r.voce.id));
  const spunta = (id: string, conMaiuscole: boolean) => {
    const da = conMaiuscole && ultimaSpunta.current ? ordineVisibile.indexOf(ultimaSpunta.current) : -1, a = ordineVisibile.indexOf(id);
    ultimaSpunta.current = id;
    setScelte(prev => {
      const next = new Set(prev ?? []);
      if (da >= 0 && a >= 0) for (const voce of ordineVisibile.slice(Math.min(da, a), Math.max(da, a) + 1)) next.add(voce);
      else if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const spuntaCapitolo = (ids: string[], tutte: boolean) => setScelte(prev => { const next = new Set(prev ?? []); for (const id of ids) if (tutte) next.delete(id); else next.add(id); return next; });
  // Una voce tolta con «Annulla» o eliminata non resta fra le scelte.
  const scelteVive = useMemo(() => { if (!scelte) return null; const esistenti = new Set(voci.map(v => v.id)); return new Set([...scelte].filter(id => esistenti.has(id))); }, [scelte, voci]);
  const inBlocco = (azione: AzioneInBlocco) => {
    if (!scelteVive?.size || !onBlocco) return;
    onBlocco(scelteVive, azione);
    if (azione.tipo === "elimina") setScelte(new Set());
    if (azione.tipo === "capitolo") espandi(azione.capitolo);
  };

  // Le righe ricevono sempre gli stessi comandi e leggono qui la versione di adesso: così non si ridisegnano tutte.
  const adesso = useRef<AzioniRiga | null>(null);
  useLayoutEffect(() => {
    adesso.current = {
      modifica: onModifica,
      attiva: id => onAttiva?.(id),
      fuoco: (id, dentro) => {
        if (!dentro) { setRigaAttiva(attiva => (attiva === id ? null : attiva)); return; }
        setRigaAttiva(id); onAttiva?.(id);
        setVoceDaCompilare(nuova => (nuova && nuova !== id ? null : nuova));
      },
      apri: (id, eAperta) => { setMisureAperte(prev => new Set([...prev].filter(m => m !== id))); onApri(eAperta ? null : id); },
      misure: (id, eAperta) => { if (eAperta) onApri(null); setMisureAperte(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); },
      stima: id => onStima?.(id),
      spunta,
      unaltra: id => { const voce = voci.find(v => v.id === id); if (voce && voci.length < MAX_VOCI_COMPUTO) nuovaVoce(capitoloDi(voce), id); },
      scarta: id => {
        if (!onScarta) return;
        const prima = ordineVisibile[ordineVisibile.indexOf(id) - 1];
        onScarta(id); setVoceDaCompilare(null); setDaRaggiungere(prima ? { id: prima, alCentro: false } : null);
      },
    };
  });
  const azioni = useMemo((): AzioniRiga => ({
    modifica: (...a) => adesso.current?.modifica(...a), attiva: (...a) => adesso.current?.attiva(...a), fuoco: (...a) => adesso.current?.fuoco(...a),
    apri: (...a) => adesso.current?.apri(...a), misure: (...a) => adesso.current?.misure(...a), stima: (...a) => adesso.current?.stima(...a),
    spunta: (...a) => adesso.current?.spunta(...a), unaltra: (...a) => adesso.current?.unaltra(...a), scarta: (...a) => adesso.current?.scarta(...a),
  }), []);

  /** Le righe da disegnare: le prime duecento dei capitoli aperti, più quelle chieste e quelle che si vedono sempre. */
  let disponibili = RIGHE_PER_VOLTA;
  const daDisegnare = visibili.map(c => {
    const contieneAperta = c.righe.some(r => r.voce.id === aperta);
    const apertoCapitolo = contieneAperta || c.haAggiornamenti || !chiusi.has(c.nome);
    const quante = apertoCapitolo ? disponibili + (righeInPiu[c.nome] ?? 0) : 0;
    const righe = apertoCapitolo ? c.righeVisibili.filter((r, n) => n < quante || sempreVisibile(r.voce.id)) : [];
    disponibili = Math.max(0, disponibili - righe.length);
    return { ...c, contieneAperta, apertoCapitolo, righe: c.righe, righeDisegnate: righe, nascoste: apertoCapitolo ? c.righeVisibili.length - righe.length : 0 };
  });
  const prezzoVuoto = useMemo(() => voci.filter(senzaPrezzo).length, [voci]);
  const conMisure = useMemo(() => voci.filter(v => v.misure.length).length, [voci]);
  const aggiungiPrima = () => nuovaVoce(CAPITOLO_BASE);
  return <section ref={radice} aria-label={t("Capitoli del computo")} className="min-w-0">
    <div className={`grid min-w-0 items-start gap-2 ${indiceLaterale ? "xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-3" : ""}`}>
      {indiceLaterale && !!capitoli.length && <ColonnaCapitoli scelto={selezionato} onScegli={scegliCapitolo} sottoScelto={sotto} onScegliSotto={setSottoScelto} capitoli={capitoli.map(c => ({
        nome: c.nome, voci: c.righe.length, importo: c.totale, daCompletare: c.daCompletare, sotto: c.sotto,
        ...(filtro || stato !== "tutte" ? { trovate: c.righe.filter(r => corrisponde(c.nome, r.voce)).length } : {}),
      }))} />}
      <div className={`min-w-0 space-y-2 ${!capitoli.length ? "xl:col-span-2" : ""}`}>
        {!!capitoli.length && <div className={indiceLaterale ? "xl:hidden" : undefined}>
          <Select value={selezionato ?? "__tutti__"} onValueChange={value => scegliCapitolo(value === "__tutti__" ? null : value)}>
            <SelectTrigger aria-label={t("Capitolo da visualizzare")} className="h-10 max-w-sm bg-card text-sm md:h-8 md:text-xs"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="__tutti__">{t("Tutti i capitoli ·")} {voci.length} {voci.length === 1 ? t("voce") : t("voci")}</SelectItem>{capitoli.map((c, n) => <SelectItem key={c.nome} value={c.nome}>{String(n + 1).padStart(2, "0")} · {c.nome} · {formatEuro(c.totale)} €</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        <div className="flex flex-wrap items-center gap-2">
          {!!voci.length && <div className="relative min-w-0 flex-1 max-md:basis-full">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label={t("Cerca lavorazioni")} placeholder={t("Cerca una lavorazione")} className="h-10 bg-card pl-8 text-base md:h-9 md:text-sm" value={ricerca}
              title={t("Invio porta alla prima voce trovata")}
              onKeyDown={e => {
                if (e.key === "Escape" && ricerca) { e.preventDefault(); setRicerca(""); }
                else if (e.key === "Enter" && filtro && !e.nativeEvent.isComposing) { e.preventDefault(); const prima = visibili.flatMap(c => c.righeVisibili).find(r => r.voce.id !== aperta); if (prima) vaiAllaVoce(prima.voce.id); }
              }}
              onChange={e => { setRicerca(e.target.value); setChiusi(new Set()); }} />
          </div>}
          {onListino && !listinoNellaBarra && <Button variant="outline" size="sm" aria-label={t("Cerca nei listini")} onClick={() => onListino(selezionato ?? undefined)}>
            <Search className="mr-1.5 h-3.5 w-3.5" /><span className="hidden sm:inline">{t("Cerca nei listini")}</span><span className="sm:hidden">{t("Listini")}</span>
          </Button>}
          {!!capitoli.length && <Button size="sm" variant="outline" className="h-10 md:h-9" disabled={voci.length >= MAX_VOCI_COMPUTO} onClick={() => nuoveVoci(selezionato ?? capitoloAperto)}>
            <Plus className="mr-1.5 h-4 w-4" />{t("Aggiungi lavorazione")}
          </Button>}
        </div>
        {scelteVive && !!capitoli.length ? <ModificaInBlocco voci={voci} scelte={scelteVive} quanteVisibili={ordineVisibile.length} capitoli={capitoli.map(c => c.nome)}
          ivaPreventivo={ivaPreventivo} vediCosti={vediCosti} onTutte={() => setScelte(new Set(ordineVisibile))} onNessuna={() => setScelte(new Set())} onApplica={inBlocco} onFine={() => setScelte(null)} />
        : <div className="flex items-center gap-1.5 max-md:overflow-x-auto max-md:pb-1 max-md:[&>*]:shrink-0 md:flex-wrap">
          {!!voci.length && <div role="group" aria-label={t("Filtra lavorazioni")} className="flex flex-wrap items-center gap-0.5">
            {([["tutte", "Tutte", null], ["da-prezzare", "Da prezzare", prezzoVuoto], ["con-misure", "Con misure", conMisure]] as const).map(([id, label, count]) => <button key={id} type="button" aria-label={count == null ? label : `${label} ${count}`} aria-pressed={stato === id} onClick={() => { setStato(id); setChiusi(new Set()); }} className={`inline-flex h-8 items-center gap-1.5 rounded px-2 text-xs ${stato === id ? "font-medium border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted"}`}>{label}{count != null && <span className={stato === id ? "text-current" : "text-muted-foreground"}>{count}</span>}</button>)}
          </div>}
          {!!capitoli.length && <Button variant="ghost" size="icon" className="h-8 w-8" title={chiusi.size ? t("Espandi tutti i capitoli") : t("Comprimi tutti i capitoli")} aria-label={chiusi.size ? t("Espandi tutti i capitoli") : t("Comprimi tutti i capitoli")} onClick={() => setChiusi(chiusi.size ? new Set() : new Set(capitoli.map(c => c.nome)))}>{chiusi.size ? <ChevronsDown className="h-3.5 w-3.5" /> : <ChevronsUp className="h-3.5 w-3.5" />}</Button>}
          {!!capitoli.length && <Button variant="outline" size="sm" className="h-8 gap-1 px-2 text-xs" disabled={capitoli.length >= 200} onClick={() => apri()}><Plus className="h-3.5 w-3.5" />{t("Aggiungi capitolo")}</Button>}
          {onBlocco && !!voci.length && <Button variant="outline" size="sm" className="h-8 gap-1 px-2 text-xs" title={t("Cambia prezzi, IVA o capitolo a più voci insieme")} onClick={() => setScelte(new Set())}><ListChecks className="h-3.5 w-3.5" />{t("Scegli voci")}</Button>}
          {!!capitoli.length && <Select value="" disabled={capitoli.length >= 200} onValueChange={value => {
            if (!value || capitoli.some(c => c.nome.toLocaleLowerCase("it") === value.toLocaleLowerCase("it"))) return;
            onCapitoli([...capitoliVuoti, value]); setCapitoloScelto(null); setRicerca(""); setStato("tutte"); setChiusi(prev => { const next = new Set(prev); next.delete(value); return next; });
          }}><SelectTrigger aria-label={t("Capitoli frequenti")} className="h-8 w-36 bg-card text-xs"><SelectValue placeholder={t("Capitolo rapido")} /></SelectTrigger><SelectContent>{capitoliFrequenti.map(n => <SelectItem key={n} value={n} disabled={capitoli.some(c => c.nome.toLocaleLowerCase("it") === n.toLocaleLowerCase("it"))}>{t(n)}</SelectItem>)}</SelectContent></Select>}
        </div>}
        {!capitoli.length && <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-card p-5 text-center">
          <Calculator className="h-6 w-6 text-muted-foreground" /><h3 className="text-sm font-semibold">{t("Costruisci il computo")}</h3>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={aggiungiPrima}><Plus className="mr-1 h-4 w-4" />{t("Aggiungi lavorazione")}</Button>
            <Button size="sm" variant="outline" onClick={() => apri()}>{t("Crea il primo capitolo")}</Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("Puoi preparare le voci anche senza prezzo e completarlo dopo.")}</p>
        </div>}
        {!!capitoli.length && <div aria-label={t("Elenco dei capitoli")} role="region" tabIndex={0} className="rounded-lg border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 md:overflow-x-auto">
          <table role="table" className="tabella-libera w-full table-fixed border-collapse text-xs max-md:block md:min-w-[650px]">
            <caption className="sr-only">{t("Lavorazioni del computo. Descrizione, unità, quantità e prezzo si modificano nella riga.")}</caption>
            <colgroup className="max-md:hidden"><col /><col className="w-[76px]" /><col className="w-[76px]" /><col className="w-[96px]" /><col className="w-[110px]" /><col className={onStima ? "w-24" : "w-16"} /></colgroup>
            <thead className="bg-muted/50 text-[11px] font-medium text-muted-foreground max-md:hidden"><tr><th scope="col" className="px-3 py-2 text-left font-medium">{t("Lavorazione")}</th><th scope="col" className="px-2 py-2 text-left font-medium">U.M.</th><th scope="col" className="px-2 py-2 text-right font-medium">{t("Quantità")}</th><th scope="col" className="px-2 py-2 text-right font-medium">{t("Prezzo unit. €")}</th><th scope="col" className="px-2 py-2 text-right font-medium">{t("Importo €")}</th><th scope="col"><span className="sr-only">{t("Azioni della voce")}</span></th></tr></thead>
            {daDisegnare.map(c => {
              const { contieneAperta, apertoCapitolo } = c;
              const parziale = c.righe.some(r => r.calcolo.errori.length||r.calcolo.importo===null||r.voce.progressione_dati?.vendita.stato==="indicativo"||r.voce.progressione_dati?.basePrezzo!=="corpo"&&r.voce.progressione_dati?.quantita.stato==="indicativo");
              const ids = scelteVive ? c.righeVisibili.map(r => r.voce.id) : [], tutteScelte = ids.length > 0 && ids.every(id => scelteVive?.has(id));
              return <tbody key={c.nome} className="border-t border-border max-md:block">
                <tr className="bg-muted/40 max-md:block"><th colSpan={6} scope="rowgroup" className="px-2 py-1 font-normal max-md:block">
                  <div className="min-h-7 items-center gap-1.5 max-md:grid max-md:grid-cols-[2rem_minmax(0,1fr)_auto_auto] md:flex">
                    {scelteVive && <Checkbox checked={tutteScelte} disabled={!ids.length} aria-label={t("Seleziona il capitolo {nome}", { nome: c.nome })} className="mx-1 max-md:col-start-1 max-md:row-start-2 max-md:size-5" onClick={() => spuntaCapitolo(ids, tutteScelte)} />}
                    <button type="button" className="flex h-7 w-6 shrink-0 items-center justify-center rounded hover:bg-muted max-md:h-10 max-md:w-8" aria-label={`${apertoCapitolo ? "Chiudi" : "Apri"} capitolo ${c.nome}`} aria-expanded={apertoCapitolo} onClick={() => { if (contieneAperta) onApri(null); setChiusi(prev => { const next = new Set(prev); if (apertoCapitolo) next.add(c.nome); else next.delete(c.nome); return next; }); }}>{apertoCapitolo ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}</button>
                    <span className="text-[10px] tabular-nums text-muted-foreground max-md:hidden">{String(c.numero).padStart(2, "0")}</span>
                    <h4 className="min-w-0 flex-1 break-words text-left text-sm font-semibold md:truncate md:text-[13px]" title={c.nome}>{c.nome}</h4>
                    <span className="shrink-0 text-left text-xs font-normal text-muted-foreground max-md:col-start-2 max-md:row-start-2">
                      {c.righe.length} {c.righe.length === 1 ? t("voce") : t("voci")}{parziale && <span className="ml-1 text-allerta-800">{t("· da completare")}</span>}
                    </span>
                    <strong className="pr-1 text-right text-xs tabular-nums max-md:col-span-2 max-md:col-start-3 max-md:row-start-2 md:min-w-[85px]">{formatEuro(c.totale)} €</strong>
                    <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 text-muted-foreground max-md:col-start-3 max-md:row-start-1 max-md:h-9 max-md:w-9" title={t("Rinomina capitolo")} aria-label={t("Rinomina capitolo {nome}", { nome: String(c.nome ?? "") })} onClick={() => apri(c.nome)}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 text-muted-foreground hover:text-red-700 dark:hover:text-red-400 max-md:col-start-4 max-md:row-start-1 max-md:h-9 max-md:w-9" title={t("Elimina capitolo")} aria-label={t("Elimina capitolo {nome}", { nome: String(c.nome ?? "") })} onClick={() => elimina(c.nome, c.righe.length)}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                </th></tr>
                {apertoCapitolo && <>
                  {c.righeDisegnate.map(({ voce, indice }, posizione) => {
                    const percorso = percorsoVoce(voce), eAperta = aperta === voce.id;
                    return <RigaVoce key={voce.id} voce={voce} indice={indice} aperta={eAperta} misureVisibili={misureAperte.has(voce.id)} evidenziata={!!vociAggiornateDaSilvio?.has(voce.id)}
                      primaEvidenziata={primaAggiornata === voce.id} nuova={voceDaCompilare === voce.id} intestazione={percorso && percorso !== (posizione ? percorsoVoce(c.righeDisegnate[posizione - 1].voce) : "") ? percorso : undefined}
                      scelta={scelteVive ? scelteVive.has(voce.id) : undefined} conStima={!!onStima} conListino={!!onListino} azioni={azioni} dettaglio={eAperta ? renderDettaglio?.(voce, indice) : undefined} />;
                  })}
                  {c.nascoste > 0 && <tr className="border-t border-border/60 max-md:block"><td colSpan={6} className="px-3 py-1 max-md:block">
                    <Button variant="ghost" size="sm" className="h-10 text-xs md:h-7" onClick={() => setRigheInPiu(prev => ({ ...prev, [c.nome]: (prev[c.nome] ?? 0) + RIGHE_PER_VOLTA }))}>{t("Mostra altre {n} voci", { n: Math.min(c.nascoste, RIGHE_PER_VOLTA) })}</Button>
                  </td></tr>}
                  <tr className="border-t border-border/60 max-md:block"><td colSpan={6} className="py-0.5 max-md:block max-md:px-3 md:pl-9">
                    <div className="flex flex-wrap items-center gap-1">
                      <Button variant="ghost" size="sm" className="h-10 gap-1 px-1.5 text-xs font-normal text-muted-foreground md:h-6 md:text-[11px]" disabled={voci.length >= MAX_VOCI_COMPUTO} onClick={() => nuoveVoci(c.nome)}><Plus className="h-3 w-3" />{t("Voce libera")}</Button>
                      {onListino && <Button variant="ghost" size="sm" className="h-10 gap-1 px-1.5 text-xs font-normal text-muted-foreground md:h-6 md:text-[11px]" disabled={voci.length >= MAX_VOCI_COMPUTO} onClick={() => nuoveVoci(c.nome, true)}><Search className="h-3 w-3" />{t("Dal listino")}</Button>}
                      {onSilvio && <Button variant="ghost" size="sm" className="h-10 gap-1 px-1.5 text-xs font-medium text-blue-800 dark:text-blue-300 md:h-6 md:text-[11px]" aria-label={t("Proponi voci con Silvio per {nome}", { nome: String(c.nome ?? "") })} onClick={() => onSilvio(c.nome)}><Sparkles className="h-3 w-3" />{t("Con Silvio")}</Button>}
                    </div>
                  </td></tr>
                </>}
              </tbody>;
            })}
          </table>
          {!visibili.length && <p className="p-4 text-xs text-muted-foreground">{stato === "da-prezzare" ? t("Nessuna voce da prezzare nei capitoli selezionati.") : t("Nessuna lavorazione trovata.")}</p>}
        </div>}
        {!!capitoli.length && <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>{capitoli.length} {capitoli.length === 1 ? t("capitolo") : t("capitoli")} · {voci.length} {voci.length === 1 ? t("voce") : t("voci")}{selezionato || filtro || stato !== "tutte" ? ` · ${ordineVisibile.length} visibili` : ""}</span>
          <span className="max-md:hidden">{t("Invio passa da descrizione a quantità, prezzo e riga dopo; frecce su e giù nella stessa colonna.")}</span>
        </div>}
      </div>
    </div>
    <Dialog open={!!dialog} onOpenChange={open => { if (!open) setDialog(null); }}><DialogContent className="max-w-md" aria-describedby={undefined}><DialogHeader><DialogTitle>{dialog?.originale ? t("Rinomina capitolo") : t("Nuovo capitolo")}</DialogTitle></DialogHeader>
      <form onSubmit={e => { e.preventDefault(); salvaNome(); }} className="space-y-4">
        <div className="space-y-2"><Label htmlFor="computo-capitolo-nome">{t("Nome del capitolo")}</Label><Input id="computo-capitolo-nome" autoFocus maxLength={300} value={nome} onChange={e => setNome(e.target.value)} placeholder={t("Es. Demolizioni e rimozioni")} /></div>{errore && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{errore}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setDialog(null)}>{t("Annulla")}</Button><Button type="submit">{dialog?.originale ? t("Salva nome") : t("Crea capitolo")}</Button></div></form>
    </DialogContent></Dialog>
    <Dialog open={!!daEliminare} onOpenChange={open => { if (!open) setDaEliminare(null); }}><DialogContent className="max-w-md">
      <DialogHeader><DialogTitle>{t("Elimina il capitolo «{nome}»", { nome: String(daEliminare?.nome ?? "") })}</DialogTitle>
        <DialogDescription>{t("Con il capitolo si tolgono")} {daEliminare?.voci === 1 ? t("la sua voce") : t("le sue {voci} voci", { voci: String(daEliminare?.voci ?? "") })}{t(". Se ci ripensi, «Annulla ultima modifica» lo rimette com'era.")}</DialogDescription></DialogHeader>
      <DialogFooter className="gap-2"><Button variant="outline" onClick={() => setDaEliminare(null)}>{t("Annulla")}</Button>
        <Button variant="destructive" onClick={() => { if (daEliminare) onEliminaCapitolo(daEliminare.nome); setDaEliminare(null); }}>{t("Elimina capitolo e voci")}</Button></DialogFooter>
    </DialogContent></Dialog>
  </section>;
}
