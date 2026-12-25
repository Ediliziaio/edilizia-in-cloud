import { ArrowDown, ArrowUp, ArrowUpRight, ChevronRight, CircleAlert, CircleCheck, Copy, FileText, Package, Truck } from "lucide-react";
import "./EccezioniOperative.css";
import { BarraAttivita, PilloleQuando, RicercaAttivita, type Pillola } from "@/components/attivita/BarraAttivita";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { giornoRoma } from "@/lib/attivita/squadra";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Fragment, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import {
  numeroOperativo, operazioniRpc, riepilogoFatturaHref,
  type ControlloPagamento, type EccezioneOperativa, type RischioMateriale, type TipoEccezione,
} from "@/lib/operazioni/operazioni";
import { cosaFare, giorniDiRitardo, motiviInBreve, ordinaEccezioni, type ColonnaEccezioni } from "@/lib/operazioni/eccezioni";
import { DettagliVerificaPagamento } from "./DettagliVerificaPagamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ElencoInArrivo, ErroreElenco } from "@/components/attivita/StatiElenco";
import { filtroScelto, tendina } from "@/components/attivita/taskViewStyles";

const GRUPPO: Record<TipoEccezione, string> = {
  ddt: "Ufficio acquisti",
  pagamento: "Amministrazione",
  cantiere: "Responsabile commessa",
};
const TIPI: Record<TipoEccezione, { nome: string; icona: typeof FileText }> = {
  pagamento: { nome: "Pagamenti", icona: FileText },
  ddt: { nome: "Bolle", icona: Truck },
  cantiere: { nome: "Materiali", icona: Package },
};
type Vista = "all" | "mine" | "free" | "today" | "late" | "closed";

function MaterialeARischio({ dati }: { dati: RischioMateriale }) {
  const t = useT();
  const copia = async (o: RischioMateriale["ordini"][number]) => {
    const testo = [
      "Oggetto: verifica consegna ordine " + o.numero,
      "",
      "Buongiorno,",
      "per l’ordine " + o.numero + " risultano ancora da consegnare " + numeroOperativo(o.residuo) + " " + (dati.unita ?? "") + " di " + dati.materiale + ".",
      "Il materiale serve entro il " + formatDateIt(dati.serve) + (dati.commessa ? " per la commessa " + dati.commessa : "") + ". Potete confermare la data di consegna?",
      "Grazie.",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(testo);
      toast.success(t("Sollecito copiato"));
    } catch {
      toast.error(t("Copia del sollecito non riuscita"));
    }
  };
  return <div className="space-y-0.5">
    <p><strong className="font-medium">{dati.materiale}</strong>{dati.fase && <span className="text-muted-foreground"> · {dati.fase}</span>}</p>
    <p><span className="font-medium text-destructive">{t("{quantita} {unita} senza consegna in tempo", { quantita: numeroOperativo(dati.mancante), unita: dati.unita ?? "" })}</span> · {t("serve il {data}", { data: formatDateIt(dati.serve) })}</p>
    {dati.ordini.map(o => <div key={o.ordine_id} className="flex flex-wrap items-center gap-x-2">
      <Link className="tap-compact !min-h-0 font-medium text-primary hover:underline" to={"/azienda/ordini-acquisto/" + o.ordine_id}>{o.numero}</Link>
      <span className="text-muted-foreground">{[o.fornitore, o.consegna && formatDateIt(o.consegna)].filter(Boolean).join(" · ")}</span>
      <button type="button" className="tap-compact -ms-1.5 inline-flex !min-h-7 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-primary/5" onClick={() => void copia(o)}>
        <Copy aria-hidden className="size-3.5" />{t("Copia sollecito")}
      </button>
    </div>)}
  </div>;
}

/** Cosa finisce qui e come se ne esce: la pagina deve spiegarsi da sola a chi la apre la prima volta. */
function Spiegazione({ tipo }: { tipo?: TipoEccezione }) {
  const t = useT();
  const voci: [TipoEccezione, string, string][] = [
    ["ddt", "Bolle mancanti", "La fattura cita una bolla che non c’è o non è collegata: caricala o collegala."],
    ["pagamento", "Fatture che non tornano", "Quantità o prezzi diversi da ordine e consegne: controlla prima di pagare."],
    ["cantiere", "Materiali in ritardo", "La consegna non arriva in tempo per il cantiere: sollecita il fornitore."],
  ];
  return <OperationalHelp>
    <ul className="space-y-2">
      {voci.filter(([chiave]) => !tipo || chiave === tipo).map(([chiave, nome, testo]) => <li key={chiave}><strong className="block font-semibold">{t(nome)}</strong>{t(testo)}</li>)}
    </ul>
    <p className="mt-2 border-t pt-2 text-muted-foreground">{t("Quando il problema è risolto la riga passa da sola fra le chiuse.")}</p>
  </OperationalHelp>;
}

/** `senzaTitolo`: la scheda «Eccezioni» delle Attività ha già il nome sopra. */
export function EccezioniOperative({ companyId, tipo, commessaId, senzaTitolo }: { companyId: string; tipo?: TipoEccezione; commessaId?: string; senzaTitolo?: boolean }) {
  const t = useT();
  const {user, role, effectiveCompany, isImpersonating} = useAuth();
  const {solaLettura, isLoading, canViewOrders, canManageSuppliers, canManagePayments} = usePermissions();
  const ready = !!user?.id && effectiveCompany?.id === companyId && !isLoading;
  const [view, setView] = useState<Vista>("all");
  const chiuse = view === "closed";
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("all");
  const [offset, setOffset] = useState(0);
  const [ordine, setOrdine] = useState("");
  const [aperta, setAperta] = useState<string | null>(null);
  const qc = useQueryClient();
  const chi = [user?.id, role, isImpersonating, solaLettura, canViewOrders, canManageSuppliers, canManagePayments];
  const dati = useQuery({
    queryKey: ["operazioni-eccezioni", companyId, tipo ?? null, commessaId ?? null, chiuse, offset, ...chi],
    enabled: ready,
    gcTime: 0,
    queryFn: () => operazioniRpc<EccezioneOperativa[]>("operazioni_eccezioni_elenco", {
      p_company: companyId, p_tipo: tipo ?? null, p_chiuse: chiuse, p_commessa: commessaId ?? null, p_offset: offset,
    }),
    refetchInterval: 60_000,
  });
  const lista = dati.isSuccess ? dati.data : [];
  // L'importo sta sulla fattura: lo legge chi può vederla, agli altri resta «—» e la tabella funziona lo stesso.
  const fatture = [...new Set(lista.filter(e => e.tipo !== "cantiere").map(e => e.origine_id))].sort();
  const { data: importi } = useQuery({
    queryKey: ["operazioni-eccezioni-importi", companyId, fatture, ...chi],
    enabled: ready && fatture.length > 0,
    retry: false,
    meta: { avvisoProprio: true },
    queryFn: async () => {
      const { data, error } = await supabase.from("fatture_ricevute").select("id, totale_documento, imponibile_totale, iva_totale").eq("company_id", companyId).in("id", fatture);
      if (error) throw error;
      return new Map((data ?? []).map(f => [f.id, f.totale_documento ?? (f.imponibile_totale == null ? null : f.imponibile_totale + (f.iva_totale ?? 0))]));
    },
  });
  const prendi = useMutation({
    meta: { avvisoProprio: true },
    mutationFn: (id: string) => operazioniRpc<void>("operazioni_eccezione_prendi", { p_company: companyId, p_id: id }),
    onSuccess: () => {
      toast.success(t("Attività presa in carico"));
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["operazioni-eccezioni", companyId] }),
  });
  const today = giornoRoma(new Date());
  const delay = (e: EccezioneOperativa) => chiuse ? 0 : giorniDiRitardo(e.scadenza, today);
  const matches = (e: EccezioneOperativa, filter: Vista) => {
    switch (filter) {
      case "mine": return e.responsabile === user?.id;
      case "free": return !e.responsabile;
      case "late": return delay(e) > 0;
      case "today": return e.scadenza?.slice(0, 10) === today;
      default: return true;
    }
  };
  const fornitore = (e: EccezioneOperativa) => e.tipo === "cantiere"
    ? [...new Set((e.dati as RischioMateriale).ordini.map(o => o.fornitore).filter(Boolean))].join(", ")
    : (e.dati as ControlloPagamento).fornitore ?? "";
  const importo = (e: EccezioneOperativa) => e.tipo === "cantiere" ? null : importi?.get(e.origine_id) ?? null;
  const term = search.trim().toLocaleLowerCase();
  const reset = () => { setView("all"); setSearch(""); setKind("all"); };
  const results = lista.filter(e => {
    if (!tipo && kind !== "all" && e.tipo !== kind) return false;
    const material = e.dati as RischioMateriale;
    const invoice = e.dati as ControlloPagamento;
    const extra = e.tipo === "cantiere"
      ? [material.materiale, material.commessa, material.fase, ...material.ordini.flatMap(o => [o.numero, o.fornitore])]
      : [invoice.fornitore, ...(invoice.ddt ?? []).map(d => d.numero),
        ...(invoice.problemi ?? []).flatMap(p => [p.descrizione, p.motivo])];
    return [e.titolo, e.nome_responsabile, t(GRUPPO[e.tipo]), t(TIPI[e.tipo].nome), ...extra]
      .join(" ").toLocaleLowerCase().includes(term);
  });
  const visible = ordinaEccezioni(results.filter(e => matches(e, view)), ordine || (chiuse ? "" : "scadenza"), { fornitore, importo });
  const heading = tipo === "cantiere" ? t("Materiali a rischio") : t("Eccezioni");
  const paged = offset > 0 || lista.length === 50;
  const conta = (filtro: Vista) => dati.isSuccess && !chiuse ? results.filter(e => matches(e, filtro)).length : undefined;
  const pillole: Pillola<Vista>[] = [
    { chiave: "all", etichetta: "Aperte", numero: conta("all") },
    { chiave: "late", etichetta: "Scadute", numero: conta("late"), allarme: true },
    { chiave: "today", etichetta: "Oggi", numero: conta("today") },
    { chiave: "mine", etichetta: "In carico a me", numero: conta("mine") },
    { chiave: "free", etichetta: "Da assegnare", numero: conta("free") },
    { chiave: "closed", etichetta: "Chiuse" },
  ];
  const conFatture = !tipo || tipo !== "cantiere";
  const colonne: { chiave: string; nome: string; ordina?: ColonnaEccezioni; classe?: string }[] = [
    { chiave: "titolo", nome: "Da sistemare", ordina: "titolo", classe: "eccezioni-prima" },
    { chiave: "motivo", nome: "Motivo" },
    { chiave: "scadenza", nome: "Scadenza", ordina: "scadenza" },
    { chiave: "ritardo", nome: "Ritardo" },
    { chiave: "fare", nome: "Cosa fare" },
    { chiave: "responsabile", nome: "Responsabile", ordina: "responsabile" },
    { chiave: "fornitore", nome: "Fornitore", ordina: "fornitore" },
    ...(conFatture ? [
      { chiave: "importo", nome: "Importo", ordina: "importo" as const, classe: "text-end" },
      { chiave: "data", nome: "Data documento" }] : []),
    ...(commessaId ? [] : [{ chiave: "commessa", nome: "Commessa" }]),
    ...(tipo ? [] : [{ chiave: "tipo", nome: "Tipo", ordina: "tipo" as const }]),
    { chiave: "azione", nome: "Azioni", classe: "eccezioni-azione" },
  ];
  const cella = (e: EccezioneOperativa, chiave: string): ReactNode => {
    const site = e.tipo === "cantiere", days = delay(e);
    switch (chiave) {
      case "tipo": { const { nome, icona: Icona } = TIPI[e.tipo]; return <span className="inline-flex items-center gap-1.5 align-middle"><Icona aria-hidden className="size-3.5 text-muted-foreground" />{t(nome)}</span>; }
      case "fornitore": return <span dir="auto" className="block max-w-[14rem] truncate" title={fornitore(e)}>{fornitore(e) || "—"}</span>;
      case "importo": { const quanto = importo(e); return <span className="tabular-nums">{quanto == null ? "—" : formatCurrency(quanto)}</span>; }
      case "data": { const giorno = site ? null : (e.dati as ControlloPagamento).data; return <span className="tabular-nums">{giorno ? formatDateIt(giorno) : "—"}</span>; }
      case "commessa": return <span dir="auto" className="block max-w-[12rem] truncate">{(site && (e.dati as RischioMateriale).commessa) || "—"}</span>;
      case "motivo": return <span className="flex max-w-[19rem] items-center gap-1.5 overflow-hidden text-ellipsis" title={motiviInBreve(e, t).join(" + ")}>{motiviInBreve(e, t).map((motivo, i) => <Fragment key={i}>{i > 0 && <span aria-hidden className="text-muted-foreground">+</span>}<span className={cn(i ? "shrink-[2]" : "", "truncate")}>{motivo}</span></Fragment>)}</span>;
      case "fare": return <span className="text-muted-foreground">{t(cosaFare(e))}</span>;
      case "responsabile": return e.nome_responsabile ? <span dir="auto">{e.nome_responsabile}</span>
        : e.responsabile || chiuse ? t(GRUPPO[e.tipo])
        : <span><span className="font-medium text-orange-700 dark:text-orange-300">{t("Da assegnare")}</span> <span className="text-muted-foreground">· {t(GRUPPO[e.tipo])}</span></span>;
      case "scadenza": return <span className={cn("tabular-nums", !chiuse && days === 0 && e.scadenza?.slice(0, 10) === today && "font-medium text-orange-700 dark:text-orange-300")}>
        {!e.scadenza ? t("Senza data") : !chiuse && e.scadenza.slice(0, 10) === today ? t("Oggi") : formatDateIt(e.scadenza)}</span>;
      case "ritardo": return chiuse ? <Badge variant="outline">{t("Chiusa")}</Badge>
        : days > 0 ? <span className="font-medium tabular-nums text-destructive">{t(days === 1 ? "{n} giorno" : "{n} giorni", { n: days })}</span> : "—";
      case "azione": return <span className="flex items-center justify-end gap-1">
        <Link className="tap-compact inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium text-primary hover:bg-primary/5"
          to={site ? "/azienda/ordini/" + e.commessa_id : riepilogoFatturaHref(e.origine_id)}>
          {site ? t("Apri commessa") : t("Apri fattura")}<ArrowUpRight aria-hidden className="size-3.5" />
        </Link>
        {!chiuse && !solaLettura && e.responsabile !== user?.id && e.puo_prendere && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={prendi.isPending} onClick={() => prendi.mutate(e.id)}>
          {e.responsabile ? t("Riassegna a me") : t("Prendi in carico")}
        </Button>}
      </span>;
    }
    return null;
  };
  if (!ready) return null;
  return <section className={cn("min-w-0 space-y-3",
    tipo === "cantiere" && dati.isSuccess && !lista.length && !chiuse && !offset && "max-lg:hidden")} aria-label={heading}>
    <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
      <h3 className={cn("me-2 flex items-center gap-2 text-base font-semibold", senzaTitolo && "sr-only")}>
        <CircleAlert aria-hidden className="size-5 text-primary" />{heading}
      </h3>
      <p className="text-xs text-muted-foreground">{t(tipo === "cantiere" ? "Materiali che rischiano di non arrivare in tempo in cantiere." : "Fatture, bolle e materiali bloccati, da sistemare.")}</p>
      <Spiegazione tipo={tipo} />
    </div>
    <BarraAttivita ricerca={<RicercaAttivita etichetta="Cerca documento, fornitore o persona" valore={search} cambia={setSearch} />}>
      {!tipo && <select aria-label={t("Filtra per tipo")} value={kind} onChange={event => setKind(event.target.value)}
        className={cn(tendina, "h-9 min-w-0 rounded-md border bg-background px-2 text-[13px] sm:h-8 sm:text-xs", kind !== "all" && filtroScelto)}>
        <option value="all">{t("Tutti i tipi")}</option>
        {Object.entries(TIPI).map(([key, { nome }]) => <option key={key} value={key}>{t(nome)}</option>)}
      </select>}
      {(view !== "all" || search || kind !== "all") && <Button size="sm" variant="ghost" className="h-9 text-xs sm:h-8" onClick={reset}>{t("Azzera filtri")}</Button>}
      {!!lista.length && (paged || visible.length !== lista.length) && <span role="status" className="text-xs text-muted-foreground">{t("In questa pagina")} · {visible.length}/{lista.length}</span>}
    </BarraAttivita>
    <PilloleQuando etichetta="Stato" pillole={pillole} scelta={view} scegli={scelta => {
      if ((scelta === "closed") !== chiuse) { reset(); setOffset(0); }
      setView(scelta); setAperta(null);
    }} />
    {dati.isLoading && <ElencoInArrivo />}
    {dati.isError && <ErroreElenco riprova={() => void dati.refetch()} />}
    {dati.isSuccess && !lista.length && <div role="status" className="flex flex-col items-center gap-1.5 rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
      {!chiuse && <CircleCheck aria-hidden className="size-7 text-emerald-600" />}
      <p className="font-medium text-foreground">{chiuse ? t("Nessuna attività chiusa.") : t("Nessuna attività aperta.")}</p>
      {!tipo && !chiuse && <p>{t("Qui compaiono fatture, bolle e materiali da controllare.")}</p>}
    </div>}
    {!!lista.length && !visible.length && <p role="status" className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">{t("Nessuna corrispondenza in questa pagina")}</p>}
    {!!visible.length && <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="eccezioni-tabella w-full border-separate border-spacing-0 text-xs">
        <thead><tr>{colonne.map(({ chiave, nome, ordina, classe }) => {
          const attiva = !!ordina && (ordine === ordina || ordine === "-" + ordina), giu = ordine.startsWith("-");
          const Freccia = giu ? ArrowDown : ArrowUp;
          return <th key={chiave} scope="col" className={classe} aria-sort={attiva ? giu ? "descending" : "ascending" : undefined}>
            {ordina ? <button type="button" onClick={() => setOrdine(ordine === ordina ? "-" + ordina : ordine === "-" + ordina ? "" : ordina)}
              className={cn("tap-compact inline-flex !min-h-0 items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", attiva && "font-semibold text-foreground")}>
              {t(nome)}{attiva && <Freccia aria-hidden className="size-3" />}</button> : t(nome)}
          </th>;
        })}</tr></thead>
        <tbody>{visible.map(e => <Fragment key={e.id}>
          <tr data-riga>{colonne.map(({ chiave, classe }) => chiave === "titolo"
            ? <th key={chiave} scope="row" className={classe}>
              <button type="button" aria-expanded={aperta === e.id} title={e.titolo} onClick={() => setAperta(aperta === e.id ? null : e.id)}
                className="flex w-full min-w-0 items-center gap-1.5 rounded text-start text-sm font-medium hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform rtl:rotate-180", aperta === e.id && "rotate-90 rtl:rotate-90")} />
                <span className="truncate" dir="auto">{e.titolo}</span>
              </button></th>
            : <td key={chiave} className={classe}>{cella(e, chiave)}</td>)}</tr>
          {aperta === e.id && <tr><td colSpan={colonne.length} className="eccezioni-dettaglio">
            <div className="sticky start-0 max-w-[min(48rem,calc(100vw-4rem))] whitespace-normal px-9 py-1 text-xs leading-5 max-sm:px-3 [&>ul]:list-none [&>ul]:p-0 [&>ul]:text-xs">
              {e.tipo === "cantiere" ? <MaterialeARischio dati={e.dati as RischioMateriale} /> : <DettagliVerificaPagamento esito={e.dati as ControlloPagamento} />}
            </div>
          </td></tr>}
        </Fragment>)}</tbody>
      </table>
    </div>}
    {paged && <div className="flex flex-wrap justify-end gap-2">
      <Button size="sm" variant="outline" disabled={!offset} onClick={() => { setSearch(""); setOffset(x => x - 50); }}>{t("Indietro")}</Button>
      <Button size="sm" variant="outline" disabled={lista.length < 50} onClick={() => { setSearch(""); setOffset(x => x + 50); }}>{t("Avanti")}</Button>
    </div>}
  </section>;
}
