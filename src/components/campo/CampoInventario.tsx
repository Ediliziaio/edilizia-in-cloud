import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, HardHat, Loader2, MapPin, MessageSquare, Minus, Plus, ScanLine, Search, ShoppingCart, Warehouse, X } from "lucide-react";
import { toast } from "sonner";
import { CampoListaRitiro } from "@/components/campo/CampoListaRitiro";
import { BarcodeScanner } from "@/components/warehouse/BarcodeScanner";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import {
  useCampoAMatricola, useCampoCantieriPrelievo, useCampoInventario, useCampoMagazzini, useCampoPrenotati, useMieiPrelievi,
  type CantierePrelievo, type StockCampo,
} from "@/hooks/campo/useCampoPrelievo";
import { useMiaGiornata } from "@/hooks/campo/useCampoGiornata";
import { useCampoWorkDay } from "@/hooks/campo/useCampoWorkDay";
import { useDebounce } from "@/hooks/useDebounce";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useCodaCampo } from "@/hooks/campo/useCodaCampo";
import { syncQueue } from "@/lib/campo/sync-queue";
import type { PrelievoInCoda } from "@/lib/campo/prelievoInCoda";
import {
  BOZZA_PRELIEVO_VUOTA, bozzaPerCantiere, bozzeCantieriPrelievo, quantitaDalLibero, quantitaNelleBozze, salvaBozzaPrelievo,
  type BozzaPrelievo, type PrelievoLocale,
} from "@/lib/campo/bozzaPrelievo";
import { formatoQuantitaMagazzino, nomeCantierePrelievo, quantitaPrelievo } from "@/lib/campo/magazzino";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const formatoInputQuantita = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 20, useGrouping: false });
const erroreSalvataggioBozza = "Non riesco a salvare il prelievo su questo dispositivo. Riprova.";
type ArticoloBozza = BozzaPrelievo["righe"][number]["articolo"];

function nomePrelievo(prelievo: PrelievoLocale, cantieri: Map<string, CantierePrelievo>, t: (testo: string) => string) {
  const cantiere = cantieri.get(prelievo.cantiere);
  return cantiere ? nomeCantierePrelievo(cantiere) : prelievo.bozza.nomeCantiere || t("Scegli cantiere");
}

export function CampoInventario({ companyId, userId, attivo, puoPrelevare, richiedeConferma, cantiereIniziale, apriBozza, onRegistrato }: {
  companyId: string;
  userId: string;
  attivo: boolean;
  puoPrelevare: boolean;
  richiedeConferma: boolean;
  cantiereIniziale?: string;
  apriBozza?: boolean;
  onRegistrato: () => void;
}) {
  const t = useT();
  const leggiBozze = useCallback(() => puoPrelevare ? bozzeCantieriPrelievo(companyId, userId) : [], [companyId, userId, puoPrelevare]);
  const [bozzePresenti, setBozze] = useState(leggiBozze);
  const coda = useCodaCampo(companyId, userId, "prelievo");
  const giaInCoda = new Set(coda.map(voce => voce.operationId));
  const bozze = bozzePresenti.filter(locale => !giaInCoda.has(locale.bozza.id));
  const [cantiereScelto, setCantiereScelto] = useState(cantiereIniziale);
  const [erroreBozza, setErroreBozza] = useState<string | null>(null);
  const [erroreInvio, setErroreInvio] = useState<string | null>(null);
  const [ricerca, setRicerca] = useState("");
  const [scansione, setScansione] = useState(false);
  const [soloDisponibili, setSoloDisponibili] = useState(true);
  // I vari magazzini a un tocco (24/11, richiesta del founder): «Tutti» o uno solo.
  const [magazzinoScelto, setMagazzinoScelto] = useState<string | null>(null);
  const inputRicerca = useRef<HTMLInputElement>(null);
  const cerca = useDebounce(ricerca.trim(), 250);
  const [aperto, setAperto] = useState(() => !!apriBozza && bozze.length > 0);
  const [vistaRitiro, setVistaRitiro] = useState(false);
  const areaRiepilogo = useRef<HTMLDivElement>(null);
  const [inSalvataggio, setInSalvataggio] = useState(false);
  const inInvio = useRef(false);
  // Tolto l'ultimo materiale, il riepilogo si chiude da solo: restava aperto su «Nessun materiale selezionato»
  // (collaudo 23/11). Non durante l'invio, che svuota le bozze e chiude per conto suo.
  useEffect(() => {
    if (!aperto || bozze.length > 0 || inInvio.current) return;
    let vivo = true;
    void Promise.resolve().then(() => { if (vivo) setAperto(false); });
    return () => { vivo = false; };
  }, [aperto, bozze.length]);
  const online = useOnlineStatus();
  const magazzini = useCampoMagazzini(companyId, attivo);
  const elencoMagazzini = magazzini.data ?? [];
  const magazzinoAttivo = elencoMagazzini.some(m => m.id === magazzinoScelto) ? magazzinoScelto : null;
  const inventario = useCampoInventario(companyId, cerca, soloDisponibili, attivo, magazzinoAttivo);
  const cantieri = useCampoCantieriPrelievo(companyId, attivo && puoPrelevare);
  // Il cantiere di oggi è già scelto: è quasi sempre quello per cui si prende il materiale.
  const giornata = useMiaGiornata(14);
  const oggi = useCampoWorkDay();
  const cantieriDiOggi = giornata.data?.giorni.find(g => g.giorno === oggi)?.cantieri.map(c => c.order_id) ?? [];
  const { data: storico } = useMieiPrelievi(companyId, attivo && puoPrelevare);

  useEffect(() => {
    if (!puoPrelevare) return;
    const leggiAggiornamento = () => {
      if (!inInvio.current) setBozze(leggiBozze());
    };
    window.addEventListener("storage", leggiAggiornamento);
    const togliListener = syncQueue.on("change", leggiAggiornamento);
    return () => {
      window.removeEventListener("storage", leggiAggiornamento);
      togliListener();
    };
  }, [leggiBozze, puoPrelevare]);

  const liberi = inventario.data?.pages.flat() ?? [];
  const recenti = [...new Map((storico?.prelievi ?? [])
    .filter(prelievo => prelievo.stato === "consegnato")
    .flatMap(prelievo => Array.isArray(prelievo.righe) ? prelievo.righe.map(riga => [riga.stock_item_id, riga.name] as const) : []))].slice(0, 4);
  const assegnabili = cantieri.isError ? [] : cantieri.data ?? [];
  const cantieriPerId = new Map(assegnabili.map((cantiere) => [cantiere.id, cantiere]));
  const diOggi = assegnabili.filter(c => cantieriDiOggi.includes(c.id));
  const cantiereAttivo = cantiereScelto ?? (bozze.length === 1 ? bozze[0].cantiere : assegnabili.length === 1 ? assegnabili[0].id
    : diOggi.length === 1 ? diOggi[0].id : "");
  const attiva = bozzaPerCantiere(bozzePresenti, companyId, userId, cantiereAttivo);
  const { bozza } = attiva;
  const { righe, inVerifica } = bozza;
  const carrello = new Map(righe.map((riga) => [riga.articolo.id, riga]));
  const cantiere = cantieriPerId.get(cantiereAttivo);
  const prenotati = useCampoPrenotati(companyId, cantiere?.id ?? "", attivo && puoPrelevare);
  const daParte = new Map((prenotati.data ?? []).map((articolo) => [articolo.id, articolo]));
  // Se l'elenco non arriva decide il server, che un articolo a matricola lo rifiuta comunque.
  const aMatricola = new Set(useCampoAMatricola(companyId, attivo && puoPrelevare).data);
  const trovato = cerca.toLocaleLowerCase();
  // In cima ciò che è da parte per questo cantiere, poi l'inventario; il libero è lo stesso per tutti.
  const articoli: StockCampo[] = [
    ...[...daParte.values()].filter((a) => (!magazzinoAttivo || a.warehouse_id === magazzinoAttivo)
      && (!trovato || liberi.some((l) => l.id === a.id) || [a.name, a.description, a.internal_code, a.ubicazione].some((testo) => testo?.toLocaleLowerCase().includes(trovato)))),
    ...liberi.filter((a) => !daParte.has(a.id)),
  ];
  const libero = new Map([...liberi.map((a) => [a.id, a.disponibile] as const), ...[...daParte.values()].map((a) => [a.id, a.disponibile - (a.prenotato ?? 0)] as const)]);
  const articoliVisibili = new Map(articoli.map((articolo) => [articolo.id, articolo]));
  const totali = quantitaNelleBozze(bozze);
  const daVerificare = bozze.filter((locale) => locale.bozza.inVerifica);

  const verificaQuantita = (articolo: ArticoloBozza, valore?: string, giaInviata = false) => {
    const quantita = quantitaPrelievo(valore ?? "");
    const prenotato = articolo.prenotato ?? 0;
    const altre = Math.max(0, Number(((totali.get(articolo.id) ?? 0) - (!giaInviata && quantita > 0 ? quantitaDalLibero(quantita, prenotato) : 0)).toPrecision(15)));
    const scheda = articoliVisibili.get(articolo.id);
    const corrente = libero.has(articolo.id) ? libero.get(articolo.id)! + prenotato : articolo.disponibile;
    const disponibile = altre > 0 ? Number((Math.max(0, corrente - prenotato - altre) + prenotato).toPrecision(15)) : corrente;
    const unita = articolo.unita_misura ? ` ${articolo.unita_misura}` : "";
    let errore: string | undefined;
    if (valore !== undefined) {
      if (!(quantita > 0)) errore = t("Inserisci una quantità maggiore di zero.");
      else if (!giaInviata && scheda && scheda.warehouse_id !== articolo.warehouse_id) {
        errore = t("Articolo spostato. Rimuovilo e aggiungilo di nuovo.");
      } else if (!giaInviata && quantita > disponibile) {
        errore = altre > 0
          ? t("Disponibili {quantita} con le altre bozze.", { quantita: `${formatoQuantitaMagazzino.format(disponibile)}${unita}` })
          : t("Disponibili {quantita}.", { quantita: `${formatoQuantitaMagazzino.format(disponibile)}${unita}` });
      }
    }
    return { altre, disponibile, errore };
  };
  const quantitaValide = bozze.filter((locale) =>
    locale.bozza.righe.every((riga) => !verificaQuantita(riga.articolo, riga.quantita, locale.bozza.inVerifica).errore));
  const cantiereConfermato = (locale: PrelievoLocale) => cantieriPerId.has(locale.cantiere)
    || (!online && !!locale.bozza.orderId && !!locale.bozza.nomeCantiere);
  const pronti = new Set(quantitaValide.filter((locale) => locale.bozza.inVerifica || cantiereConfermato(locale))
    .map((locale) => locale.chiave));
  const daInviare = (daVerificare.length ? daVerificare : bozze).filter((locale) => pronti.has(locale.chiave));
  const bozzeRitiro = daVerificare.length ? [] : !online && !cantieri.data
    ? quantitaValide.filter(({ bozza }) => !!bozza.orderId && !!bozza.nomeCantiere)
    : daInviare;
  const haRitiro = bozzeRitiro.reduce((totale, { bozza }) => totale + bozza.righe.length, 0) > 1;
  const mostraRitiro = haRitiro && vistaRitiro;
  const puoInviare = puoPrelevare && !inSalvataggio && daInviare.length > 0;
  const articoliInBozza = bozze[0]?.bozza.righe.length ?? 0;
  const numeroInvii = daInviare.length || bozze.length;
  const invia = !online ? numeroInvii === 1 ? t("Metti in coda") : t("Metti in coda {n} prelievi", { n: numeroInvii })
    : daVerificare.length ? t("Verifica invio") : richiedeConferma
    ? numeroInvii === 1 ? t("Invia richiesta") : t("Invia {n} richieste", { n: numeroInvii })
    : numeroInvii === 1 ? t("Registra prelievo") : t("Registra {n} prelievi", { n: numeroInvii });

  const scriviBozza = (locale: PrelievoLocale, prossima: BozzaPrelievo) => {
    const scelto = cantieriPerId.get(prossima.orderId);
    const daSalvare = prossima.righe.length ? {
      ...prossima,
      id: prossima.id || crypto.randomUUID(),
      nomeCantiere: scelto ? nomeCantierePrelievo(scelto) : prossima.nomeCantiere,
    } : BOZZA_PRELIEVO_VUOTA;
    const esito = salvaBozzaPrelievo(locale.chiave, locale.bozza, daSalvare);
    if (esito.stato === "cambiata") {
      setBozze(leggiBozze());
      setErroreBozza(t("La bozza è cambiata in un’altra scheda. Controlla il prelievo aggiornato."));
      return null;
    }
    if (esito.stato === "errore") {
      setErroreBozza(t(erroreSalvataggioBozza));
      return null;
    }
    setErroreBozza(null);
    setBozze(leggiBozze());
    return daSalvare;
  };

  const aggiornaBozza = (locale: PrelievoLocale, prossima: BozzaPrelievo) => {
    if (inInvio.current || locale.bozza.inVerifica) return;
    if (scriviBozza(locale, prossima)) setErroreInvio(null);
  };

  const rimuovi = (locale: PrelievoLocale, id: string) => aggiornaBozza(locale, {
    ...locale.bozza, righe: locale.bozza.righe.filter((riga) => riga.articolo.id !== id),
  });
  const aggiorna = (locale: PrelievoLocale, id: string, quantita: string) => aggiornaBozza(locale, {
    ...locale.bozza, righe: locale.bozza.righe.map((riga) => riga.articolo.id === id ? { ...riga, quantita } : riga),
  });

  const aggiungi = (materiale: StockCampo) => {
    const { id, name, warehouse_id, magazzino, ubicazione, internal_code, unita_misura, disponibile, prenotato } = materiale;
    const limite = verificaQuantita(materiale).disponibile;
    if (!cantiere || inVerifica || righe.length >= 100 || carrello.has(id) || limite <= 0) return;
    if (righe.length && warehouse_id !== righe[0].articolo.warehouse_id) return;
    setCantiereScelto(cantiere.id);
    aggiornaBozza(attiva, { ...bozza, orderId: cantiere.id, righe: [...righe, {
      articolo: { id, name, warehouse_id, magazzino, ubicazione, internal_code, unita_misura, disponibile, ...(prenotato ? { prenotato } : {}) },
      quantita: formatoInputQuantita.format(Math.min(1, limite)),
    }] });
  };

  const registra = async () => {
    if (inInvio.current || !puoInviare) return;
    inInvio.current = true;
    setInSalvataggio(true);
    setErroreInvio(null);
    const preparati: PrelievoLocale[] = [];
    try {
      for (const locale of daInviare) {
        const tentativo = scriviBozza(locale, { ...locale.bozza, orderId: locale.cantiere, inVerifica: true });
        if (!tentativo) throw new Error("Controlla le bozze prima di riprovare.");
        preparati.push({ ...locale, bozza: tentativo });
      }
      await syncQueue.enqueueBatch<PrelievoInCoda>(preparati.map(locale => ({
        type: "prelievo",
        dedupKey: JSON.stringify([companyId, userId, locale.bozza.id]),
        operationId: locale.bozza.id,
        payload: { company_id: companyId, user_id: userId, order_id: locale.cantiere, locale },
      })));
      if (!online) toast.success(preparati.length === 1 ? t("Prelievo in coda") : t("Prelievi in coda"));
      if (preparati.length === bozze.length) {
        setAperto(false);
        setVistaRitiro(false);
        onRegistrato();
      }
    } catch {
      for (const locale of preparati) {
        const prima = daInviare.find(item => item.chiave === locale.chiave);
        if (prima) salvaBozzaPrelievo(locale.chiave, locale.bozza, prima.bozza);
      }
      setBozze(leggiBozze());
      setErroreInvio(t("Non riesco a mettere i prelievi in coda. Le bozze restano disponibili."));
    } finally {
      inInvio.current = false;
      setInSalvataggio(false);
    }
  };

  return (
    <div className={cn("space-y-2 sm:space-y-3", puoPrelevare && bozze.length > 0 && "pb-12 md:pb-14")}>
      {!aperto && erroreBozza && <p role="alert" className="text-sm text-destructive">{erroreBozza}</p>}
      {puoPrelevare && (cantieri.isError ? (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border px-2 text-sm">
          <span>{t("Cantieri non disponibili")}</span>
          <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => void cantieri.refetch()}>{t("Riprova")}</Button>
        </div>
      ) : (
        <div>
        {/* Collaudo 23/11: il cantiere stava in cima senza dire a cosa serve, su due righe in grassetto. */}
        <p className="mb-1 text-xs text-muted-foreground">{t("Prelevi per il cantiere")}</p>
        <div className="relative">
          <HardHat aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 z-[1] h-4 w-4 -translate-y-1/2 text-primary" />
          <UniformSelect aria-label={t("Cantiere attivo")} value={cantiere?.id ?? ""}
            disabled={inSalvataggio || !assegnabili.length}
            onChange={(event) => setCantiereScelto(event.target.value)}
            className="h-auto !min-h-11 w-full gap-2 rounded-lg bg-primary/5 py-1 pl-8 pr-2 text-left text-sm font-medium leading-tight [&>span]:line-clamp-1 [&>span]:min-w-0 [&>span]:[overflow-wrap:anywhere] [&>svg]:shrink-0">
            <option value="" disabled>
              {bozza.nomeCantiere && !online ? bozza.nomeCantiere : cantieri.isLoading ? t("Carico i cantieri…")
                : assegnabili.length ? t("Scegli cantiere") : t("Nessun cantiere assegnato")}
            </option>
            {assegnabili.map((item) => <option key={item.id} value={item.id}>{nomeCantierePrelievo(item)}</option>)}
          </UniformSelect>
        </div>
        {!cantiere && assegnabili.length > 0 && (
          <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">{t("Scegli il cantiere: poi tocca «Aggiungi» sui materiali che prendi.")}</p>
        )}
        </div>
      ))}
      {elencoMagazzini.length > 1 && (
        <div role="radiogroup" aria-label={t("Magazzino")} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]">
          {[{ id: null as string | null, nome: t("Tutti i magazzini"), n: null as number | null },
            ...elencoMagazzini.map(m => ({ id: m.id as string | null, nome: m.nome, n: Number(m.articoli_disponibili) }))].map(m => (
            <button key={m.id ?? "tutti"} type="button" role="radio" aria-checked={magazzinoAttivo === m.id}
              onClick={() => setMagazzinoScelto(m.id)}
              className={cn("min-h-11 shrink-0 rounded-full border px-3.5 text-sm font-semibold",
                magazzinoAttivo === m.id ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>
              <Warehouse aria-hidden="true" className="me-1 inline size-3.5" />{m.nome}
              {m.n !== null && <span className="ms-1 font-normal opacity-80">· {m.n}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-stretch gap-2">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input ref={inputRicerca} type="search" aria-label={t("Cerca nell’inventario")} value={ricerca}
            title={t("Cerca per materiale, codice o ubicazione")} placeholder={t("Cerca")}
            onChange={(e) => setRicerca(e.target.value)}
            className={cn("h-11 rounded-lg pl-8 text-base [&::-webkit-search-cancel-button]:hidden", ricerca && "pr-11")} />
          {ricerca && (
            <Button type="button" variant="ghost" size="icon" aria-label={t("Cancella la ricerca")}
              className="absolute right-0 top-0 h-11 w-11" onClick={() => {
                setRicerca("");
                inputRicerca.current?.focus();
              }}>
              <X aria-hidden="true" className="h-4 w-4" />
            </Button>
          )}
        </div>
        <Button type="button" variant="outline" size="icon" className="size-11 shrink-0 rounded-lg"
          aria-label={t("Scansiona codice articolo")} title={t("Scansiona codice articolo")} onClick={() => setScansione(true)}>
          <ScanLine className="size-5" aria-hidden="true" />
        </Button>
        <UniformSelect aria-label={t("Disponibilità dei materiali")} value={soloDisponibili ? "disponibili" : "tutti"}
          onChange={(e) => setSoloDisponibili(e.target.value === "disponibili")}
          className="h-11 w-[7.25rem] shrink-0 rounded-lg px-2.5 text-sm sm:w-32">
          <option value="disponibili">{t("Disponibili")}</option>
          <option value="tutti">{t("Tutti")}</option>
        </UniformSelect>
      </div>
      <BarcodeScanner open={attivo && scansione} onOpenChange={setScansione} onScan={codice => {
        setRicerca(codice);
        setSoloDisponibili(false);
      }} />
      {!ricerca && recenti.length > 0 && (
        <section aria-label={t("Ultimi materiali prelevati")} className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs font-medium text-muted-foreground">{t("Recenti")}</span>
          <div className="flex min-w-0 gap-1.5 overflow-x-auto p-0.5">
            {recenti.map(([id, nome]) => (
              <button key={id} type="button" className="min-h-11 max-w-40 shrink-0 truncate rounded-lg border px-2 text-xs font-medium"
                title={nome} onClick={() => { setRicerca(nome); setSoloDisponibili(false); }}>{nome}</button>
            ))}
          </div>
        </section>
      )}

      {prenotati.isError && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border px-2 text-sm">
          <span>{t("Non riesco a leggere il materiale da parte per il cantiere.")}</span>
          <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => void prenotati.refetch()}>{t("Riprova")}</Button>
        </div>
      )}
      {!online && !articoli.length && cerca && inventario.isPaused ? (
        <p role="status" className="rounded-xl border p-3 text-sm text-muted-foreground">{t("I risultati di questa ricerca non sono sul telefono. Riprova quando torna la rete.")}</p>
      ) : inventario.isLoading ? (
        <div role="status" className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /><span className="sr-only">{t("Carico l’inventario")}</span></div>
      ) : inventario.isError && !inventario.isFetchNextPageError ? (
        <div role="alert" className="space-y-2 rounded-xl border p-4 text-sm">
          <p>{t("Non riesco a caricare l’inventario.")}</p>
          <Button variant="outline" size="sm" onClick={() => void inventario.refetch()}>{t("Riprova")}</Button>
        </div>
      ) : articoli.length === 0 ? (
        <div className="rounded-xl border border-dashed p-3 text-center text-muted-foreground">
          <p className="text-sm">{soloDisponibili ? t("Nessun materiale disponibile.") : t("Nessun materiale trovato.")}</p>
          {soloDisponibili && (
            <Button type="button" variant="outline" size="sm" className="mt-2 min-h-11" onClick={() => setSoloDisponibili(false)}>
              {t("Mostra tutti")}
            </Button>
          )}
        </div>
      ) : (
        <ul className="space-y-1.5 sm:space-y-2">
          {articoli.map((articolo) => {
            const riga = carrello.get(articolo.id);
            const { altre, disponibile, errore } = verificaQuantita(riga?.articolo ?? articolo, riga?.quantita, inVerifica);
            const residuoPerCantiere = puoPrelevare && !!cantiere && !inVerifica && altre > 0;
            const stessoMagazzino = !righe.length || articolo.warehouse_id === righe[0].articolo.warehouse_id;
            const puoAggiungere = puoPrelevare && !!cantiere && !inVerifica && articolo.disponibile > 0 && stessoMagazzino && !aMatricola.has(articolo.id);
            return (
              <li key={articolo.id} className={cn("rounded-xl border bg-card px-2.5 py-1.5 sm:px-3.5 sm:py-2.5", riga && "border-primary", articolo.disponibile <= 0 && "opacity-70")}>
                <div className="flex items-center justify-between gap-2 sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold leading-snug sm:text-base">{articolo.name}</p>
                    {/* Una riga sola sotto il nome: codice · scaffale · magazzino (il magazzino se non è già scelto). */}
                    {(() => {
                      const dove = [articolo.internal_code, articolo.ubicazione, magazzinoAttivo ? null : articolo.magazzino].filter(Boolean).join(" · ");
                      if (!dove && magazzinoAttivo) return null;
                      return (
                        <p className="mt-0.5 flex items-start gap-1 text-xs leading-snug text-muted-foreground">
                          <MapPin aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
                          <span className="min-w-0 break-words">{dove || t("Senza ubicazione")}</span>
                        </p>
                      );
                    })()}
                    {!!articolo.prenotato && (
                      <p className="mt-1 text-xs font-medium text-primary">{t("{quantita} da parte per questo cantiere", { quantita: `${formatoQuantitaMagazzino.format(articolo.prenotato)}${articolo.unita_misura ? ` ${articolo.unita_misura}` : ""}` })}</p>
                    )}
                    {puoPrelevare && altre > 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">{t("{quantita} in altre bozze", { quantita: `${formatoQuantitaMagazzino.format(altre)}${articolo.unita_misura ? ` ${articolo.unita_misura}` : ""}` })}</p>
                    )}
                  </div>
                  <div className="flex max-w-[44%] shrink-0 flex-col items-end gap-1">
                    <div className="max-w-full text-right">
                      <p className={cn("break-words font-bold leading-tight tabular-nums", articolo.disponibile <= 0 && "text-destructive")}>
                        {articolo.disponibile <= 0 ? t("Esaurito") : `${formatoQuantitaMagazzino.format(residuoPerCantiere ? disponibile : articolo.disponibile)} ${articolo.unita_misura ?? ""}`}
                      </p>
                      {residuoPerCantiere && <p className="text-xs text-muted-foreground">{t("Per il cantiere")}</p>}
                    </div>
                    {puoAggiungere && !riga && (
                      <Button type="button" variant="outline" className="min-h-11 gap-1 px-2" disabled={inSalvataggio || righe.length >= 100 || disponibile <= 0}
                        onClick={() => aggiungi(articolo)} aria-label={t("Aggiungi {nome} al prelievo", { nome: articolo.name })}>
                        <Plus aria-hidden="true" className="h-4 w-4" /> {t("Aggiungi")}
                      </Button>
                    )}
                  </div>
                </div>
                {puoPrelevare && riga && (
                  <div className="mt-1.5 rounded-lg bg-primary/5 p-1">
                    <QuantitaMateriale id={`qta-${articolo.id}`} articolo={articolo} valore={riga.quantita}
                      disponibile={disponibile} errore={errore} bloccata={inSalvataggio || inVerifica}
                      onChange={(valore) => aggiorna(attiva, articolo.id, valore)} onRemove={() => rimuovi(attiva, articolo.id)} />
                  </div>
                )}
                {puoPrelevare && aMatricola.has(articolo.id) &&
                  <p className="mt-1 text-xs text-muted-foreground">{t("Ha le matricole: lo consegna il magazzino.")}</p>}
                {puoPrelevare && !stessoMagazzino && !aMatricola.has(articolo.id) && articolo.disponibile > 0 &&
                  <p className="mt-1 text-xs text-muted-foreground">{t("Prelievo da un altro magazzino.")}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {inventario.hasNextPage && (
        <Button type="button" variant="outline" className="min-h-11 w-full" disabled={inventario.isFetchingNextPage}
          onClick={() => void inventario.fetchNextPage()}>
          {inventario.isFetchingNextPage ? t("Carico…") : inventario.isFetchNextPageError ? t("Riprova a caricare") : t("Altri articoli")}
        </Button>
      )}

      {attivo && puoPrelevare && bozze.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-2xl px-3 sm:px-4 md:bottom-4">
          <Button type="button" className="min-h-11 w-full gap-2 rounded-lg text-sm font-semibold shadow-lg" onClick={() => setAperto(true)}>
            <ShoppingCart aria-hidden="true" className="h-4 w-4 shrink-0" />
            {daVerificare.length ? t("Verifica prelievo") : t("Rivedi")} · {bozze.length > 1
              ? t("{n} prelievi", { n: bozze.length })
              : articoliInBozza === 1 ? t("{n} materiale", { n: articoliInBozza }) : t("{n} materiali", { n: articoliInBozza })}
          </Button>
        </div>
      )}

      <Sheet open={attivo && puoPrelevare && aperto} onOpenChange={(value) => {
        if (!inInvio.current) setAperto(value);
      }}>
        <SheetContent side="bottom" className="mx-auto flex max-h-[calc(100dvh-env(safe-area-inset-top)-0.5rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-t-2xl px-0 pb-0 pt-3.5 sm:max-h-[88dvh] sm:pt-4">
          <SheetHeader className="shrink-0 space-y-0.5 px-3 pb-2 pr-12 text-left sm:px-4">
            <SheetTitle className="text-base sm:text-lg">{bozze.length > 1 ? t("Riepilogo prelievi") : t("Riepilogo prelievo")}</SheetTitle>
            <SheetDescription className={cn("text-xs leading-snug", !daVerificare.length && !richiedeConferma && "sr-only")}>
              {daVerificare.length ? t("Verifica gli invii in sospeso per continuare.")
                : richiedeConferma ? t("Il magazzino conferma prima dello scarico.") : t("Controlla quantità e destinazioni.")}
            </SheetDescription>
          </SheetHeader>
          {haRitiro && (
            <div className="shrink-0 px-3 pb-2 sm:px-4">
              <div role="group" aria-label={t("Vista riepilogo")} className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5">
                {[{ ritiro: false, testo: "Per cantiere" }, { ritiro: true, testo: "Per ubicazione" }].map(({ ritiro, testo }) => (
                  <button key={testo} type="button" aria-pressed={mostraRitiro === ritiro}
                    className={cn("min-h-11 rounded-md px-1 text-sm font-semibold", mostraRitiro === ritiro ? "bg-background text-primary shadow-sm" : "text-muted-foreground")}
                    onClick={() => {
                      setVistaRitiro(ritiro);
                      if (areaRiepilogo.current) areaRiepilogo.current.scrollTop = 0;
                    }}>
                    {t(testo)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div ref={areaRiepilogo} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain border-t px-3 py-2 sm:px-4 sm:py-3">
            {!bozze.length && <p className="text-sm text-muted-foreground">{t("Nessun materiale selezionato.")}</p>}
            {mostraRitiro ? (
              <CampoListaRitiro inventario={articoliVisibili} prelievi={bozzeRitiro.map((locale) => ({
                cantiere: locale.cantiere, nome: nomePrelievo(locale, cantieriPerId, t), righe: locale.bozza.righe,
              }))} />
            ) : bozze.map((locale) => {
              const gruppo = locale.bozza;
              const nome = nomePrelievo(locale, cantieriPerId, t);
              const bloccata = inSalvataggio || gruppo.inVerifica;
              return (
                <section key={locale.chiave} aria-label={nome} className="min-w-0 rounded-xl border">
                  <div className="space-y-1 rounded-t-xl bg-muted/50 px-2 py-1.5 sm:px-3">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="flex min-w-0 items-start gap-1.5 text-sm font-semibold leading-snug">
                        <HardHat aria-hidden="true" className="mt-px h-4 w-4 shrink-0 text-primary" />
                        <span className="min-w-0 break-words">{nome}</span>
                      </h3>
                      {(gruppo.inVerifica || !pronti.has(locale.chiave)) && (
                        <span className="shrink-0 text-xs font-medium text-amber-800 dark:text-amber-300">
                          {gruppo.inVerifica ? t("Da verificare") : t("Da completare")}
                        </span>
                      )}
                    </div>
                    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                      <Warehouse aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-words">{gruppo.righe[0].articolo.magazzino ?? t("Senza ubicazione")}</span>
                    </p>
                    {!gruppo.inVerifica && !cantiereConfermato(locale) && (
                      <UniformSelect aria-label={t("Cantiere di destinazione")} value="" disabled={bloccata || !assegnabili.length}
                        onChange={(event) => aggiornaBozza(locale, { ...gruppo, orderId: event.target.value })}
                        className="h-11 w-full rounded-lg px-2 text-sm">
                        <option value="" disabled>{assegnabili.length ? t("Scegli cantiere") : t("Cantieri non disponibili")}</option>
                        {assegnabili.map((item) => <option key={item.id} value={item.id}>{nomeCantierePrelievo(item)}</option>)}
                      </UniformSelect>
                    )}
                  </div>

                  <ul className="divide-y border-t">
                    {gruppo.righe.map(({ articolo, quantita }) => {
                      const id = `riepilogo-${gruppo.id}-${articolo.id}`;
                      const ubicazione = articoliVisibili.get(articolo.id)?.ubicazione ?? articolo.ubicazione;
                      const verifica = verificaQuantita(articolo, quantita, gruppo.inVerifica);
                      return (
                        <li key={articolo.id} className="space-y-1 px-2 py-1.5 sm:px-3 sm:py-2">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                            <Label htmlFor={id} className="min-w-0 break-words">{articolo.name}</Label>
                            {ubicazione && <p className="min-w-0 break-words text-xs text-muted-foreground">{ubicazione}</p>}
                          </div>
                          <QuantitaMateriale id={id} articolo={articolo} valore={quantita}
                            disponibile={verifica.disponibile} errore={verifica.errore} bloccata={bloccata}
                            inRiepilogo onChange={(valore) => aggiorna(locale, articolo.id, valore)} onRemove={() => rimuovi(locale, articolo.id)} />
                        </li>
                      );
                    })}
                  </ul>

                  {(!gruppo.inVerifica || gruppo.note.trim()) && (
                    <Collapsible defaultOpen={!!gruppo.note.trim()} className="border-t px-2 sm:px-3">
                      <CollapsibleTrigger asChild>
                        <Button type="button" variant="ghost" className="group min-h-11 w-full justify-start gap-1.5 px-1 text-xs">
                          <MessageSquare aria-hidden="true" className="h-3.5 w-3.5" />
                          {gruppo.note.trim() ? t("Nota") : t("Aggiungi nota")}
                          <ChevronDown aria-hidden="true" className="ml-auto h-4 w-4 group-data-[state=open]:rotate-180" />
                        </Button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="pb-2">
                        <Label htmlFor={`prelievo-note-${gruppo.id}`} className="sr-only">{t("Note facoltative")}</Label>
                        <Textarea id={`prelievo-note-${gruppo.id}`} rows={2} value={gruppo.note} disabled={bloccata} className="min-h-14 text-base sm:text-sm"
                          onChange={(event) => aggiornaBozza(locale, { ...gruppo, note: event.target.value })} />
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </section>
              );
            })}
          </div>
          <div className="shrink-0 space-y-1.5 border-t bg-background px-3 pb-[calc(.5rem+env(safe-area-inset-bottom))] pt-2 sm:px-4">
            {!online && <p role="status" className="text-xs text-muted-foreground">{t("I prelievi in coda partono quando torna la rete.")}</p>}
            {online && !daVerificare.length && daInviare.length > 0 && daInviare.length < bozze.length && (
              <p className="text-xs text-muted-foreground">{t("Invii solo i prelievi pronti.")}</p>
            )}
            {(erroreBozza || erroreInvio) && (
              <p role="alert" className="max-h-16 overflow-y-auto break-words text-xs text-destructive">{erroreBozza || erroreInvio}</p>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="min-h-11 shrink-0 px-2.5 text-sm" disabled={inSalvataggio}
                onClick={() => setAperto(false)}>{t("Inventario")}</Button>
              {!!bozze.length && (
                <Button type="button" className="min-h-11 min-w-0 flex-1 gap-1.5 whitespace-normal px-2.5 text-sm leading-tight"
                  onClick={() => void registra()} disabled={!puoInviare}>
                  {inSalvataggio ? <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" /> : <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
                  {inSalvataggio ? t("Invio…") : invia}
                </Button>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function QuantitaMateriale({ id, articolo, valore, disponibile, errore, bloccata, inRiepilogo, onChange, onRemove }: {
  id: string;
  articolo: Pick<StockCampo, "name" | "unita_misura">;
  valore: string;
  disponibile: number;
  errore?: string;
  bloccata: boolean;
  inRiepilogo?: boolean;
  onChange: (valore: string) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const quantita = quantitaPrelievo(valore);
  const meno = Number((quantita - 1).toFixed(8));
  const piu = Math.min(disponibile, Number((quantita + 1).toFixed(8)));

  return (
    <div>
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="outline" size="icon" className="min-h-11 w-11 shrink-0"
          disabled={bloccata || !(meno > 0)} aria-label={t("Diminuisci quantità di {nome}", { nome: articolo.name })}
          onClick={() => onChange(formatoInputQuantita.format(meno))}>
          <Minus aria-hidden="true" className="h-4 w-4" />
        </Button>
        <Input id={id} inputMode="decimal"
          aria-label={inRiepilogo ? t("Verifica quantità di {nome}", { nome: articolo.name }) : t("Quantità di {nome}", { nome: articolo.name })} aria-invalid={!!errore}
          aria-describedby={errore ? `${id}-errore` : undefined}
          value={valore} disabled={bloccata} onChange={(e) => onChange(e.target.value)}
          className="min-h-11 min-w-12 max-w-24 flex-1 px-1 text-center text-base tabular-nums" />
        {articolo.unita_misura && <span className="min-w-0 max-w-16 break-words text-sm text-muted-foreground">{articolo.unita_misura}</span>}
        <Button type="button" variant="outline" size="icon" className="min-h-11 w-11 shrink-0"
          disabled={bloccata || !(piu > quantita)} aria-label={t("Aumenta quantità di {nome}", { nome: articolo.name })}
          onClick={() => onChange(formatoInputQuantita.format(piu))}>
          <Plus aria-hidden="true" className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="ml-auto min-h-11 w-11 shrink-0" disabled={bloccata}
          aria-label={inRiepilogo ? t("Togli {nome} dal riepilogo", { nome: articolo.name }) : t("Rimuovi {nome}", { nome: articolo.name })} onClick={onRemove}>
          <X aria-hidden="true" className="h-4 w-4" />
        </Button>
      </div>
      {errore && <p id={`${id}-errore`} className="mt-1 text-xs font-medium text-destructive">{errore}</p>}
    </div>
  );
}
