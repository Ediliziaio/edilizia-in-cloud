import { ArrowUpRight, CircleAlert, FileText, Package, Search, Truck, UserRound } from "lucide-react";
import "./EccezioniOperative.css";
import { giornoRoma } from "@/lib/attivita/squadra";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { formatDateIt } from "@/lib/formatters";
import {
  numeroOperativo, operazioniRpc, riepilogoFatturaHref,
  type ControlloPagamento, type EccezioneOperativa, type RischioMateriale, type TipoEccezione,
} from "@/lib/operazioni/operazioni";
import { DettagliVerificaPagamento } from "./DettagliVerificaPagamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const GRUPPO: Record<TipoEccezione, string> = {
  ddt: "Ufficio acquisti",
  pagamento: "Amministrazione",
  cantiere: "Responsabile commessa",
};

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
  return <div className="space-y-2 text-sm">
    <p><strong>{dati.materiale}</strong>{dati.fase && " · " + dati.fase} · {t("serve il {data}", { data: formatDateIt(dati.serve) })}</p>
    <p>{t("{quantita} {unita} senza consegna in tempo", { quantita: numeroOperativo(dati.mancante), unita: dati.unita ?? "" })}</p>
    {dati.ordini.map(o => <div key={o.ordine_id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Link className="text-primary underline" to={"/azienda/ordini-acquisto/" + o.ordine_id}>{o.numero}</Link>
      <span>{[o.fornitore, o.consegna && formatDateIt(o.consegna)].filter(Boolean).join(" · ")}</span>
      <Button size="sm" variant="ghost" onClick={() => void copia(o)}>{t("Copia sollecito")}</Button>
    </div>)}
  </div>;
}

export function EccezioniOperative({ companyId, tipo, commessaId }: { companyId: string; tipo?: TipoEccezione; commessaId?: string }) {
  const t = useT();
  const {user, role, effectiveCompany, isImpersonating} = useAuth();
  const {solaLettura, isLoading, canViewOrders, canManageSuppliers, canManagePayments} = usePermissions();
  const ready = !!user?.id && effectiveCompany?.id === companyId && !isLoading;
  const [chiuse, setChiuse] = useState(false);
  const [search, setSearch] = useState("");
  const [view,setView]=useState("all");
  const [kind, setKind] = useState("all");
  const [offset, setOffset] = useState(0);
  const qc = useQueryClient();
  const dati = useQuery({
    queryKey: ["operazioni-eccezioni", companyId, tipo ?? null, commessaId ?? null, chiuse, offset,
      user?.id, role, isImpersonating, solaLettura, canViewOrders, canManageSuppliers, canManagePayments],
    enabled: ready,
    gcTime: 0,
    queryFn: () => operazioniRpc<EccezioneOperativa[]>("operazioni_eccezioni_elenco", {
      p_company: companyId, p_tipo: tipo ?? null, p_chiuse: chiuse, p_commessa: commessaId ?? null, p_offset: offset,
    }),
    refetchInterval: 60_000,
  });
  const prendi = useMutation({
    mutationFn: (id: string) => operazioniRpc<void>("operazioni_eccezione_prendi", { p_company: companyId, p_id: id }),
    onSuccess: () => {
      toast.success(t("Attività presa in carico"));

    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["operazioni-eccezioni", companyId] }),
  });
  if (!ready) return null;
  const lista = dati.isSuccess ? dati.data : [];
  const today = giornoRoma(new Date());
  const delay = (e: EccezioneOperativa) => chiuse || !e.scadenza ? 0 :
    differenceInCalendarDays(parseISO(today), parseISO(e.scadenza.slice(0, 10)));
  const matches = (e: EccezioneOperativa, filter: string) => {
    switch (filter) {
      case "mine": return e.responsabile === user.id;
      case "free": return !e.responsabile;
      case "late": return delay(e) > 0;
      case "today": return e.scadenza?.slice(0, 10) === today;
      default: return true;
    }
  };
  const term = search.trim().toLocaleLowerCase();
  const types = { pagamento: t("Pagamenti"), ddt: "DDT", cantiere: t("Materiali") };
  const icons = { pagamento: FileText, ddt: Truck, cantiere: Package };
  const reset = () => { setView("all"); setSearch(""); setKind("all"); };
  const results = lista.filter(e => {
    if (!tipo && kind !== "all" && e.tipo !== kind) return false;
    const material = e.dati as RischioMateriale;
    const invoice = e.dati as ControlloPagamento;
    const extra = e.tipo === "cantiere"
      ? [material.materiale, material.commessa, material.fase, ...material.ordini.flatMap(o => [o.numero, o.fornitore])]
      : [invoice.fornitore, ...(invoice.ddt ?? []).map(d => d.numero),
        ...(invoice.problemi ?? []).flatMap(p => [p.descrizione, p.motivo])];
    return [e.titolo, e.nome_responsabile, t(GRUPPO[e.tipo]), types[e.tipo], ...extra]
      .join(" ").toLocaleLowerCase().includes(term);
  });
  const visible = results.filter(e => matches(e, view));
  if (!chiuse) visible.sort((a,b) => (a.scadenza || "9999").localeCompare(b.scadenza || "9999"));
  const heading = tipo === "cantiere" ? t("Materiali a rischio") : t("Eccezioni");
  const paged = offset > 0 || lista.length === 50;
  return <section className={cn("overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm",
    tipo === "cantiere" && dati.isSuccess && !lista.length && !chiuse && !offset && "max-lg:hidden")} aria-label={heading}>
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <h3 className="flex items-center gap-2 text-base font-semibold">
        <CircleAlert aria-hidden className="size-5 text-primary" />{heading}
      </h3>
      <div className="flex gap-1 rounded-lg bg-muted p-1">
        {[false,true].map(closed => <button key={String(closed)} type="button" aria-pressed={chiuse === closed}
          className="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
          onClick={() => { if (chiuse !== closed) { reset(); setChiuse(closed); setOffset(0); } }}>
          {closed ? t("Chiuse") : t("Aperte")}
        </button>)}
      </div>
    </div>
    {dati.isLoading && <p role="status" className="px-4 pb-4 text-sm text-muted-foreground">{t("Caricamento attività…")}</p>}
    {dati.isError && <p role="alert" className="px-4 pb-4 text-sm">{t("Attività non disponibili.")}{" "}
      <button type="button" className="underline" onClick={() => void dati.refetch()}>{t("Riprova")}</button>
    </p>}
    {dati.isSuccess && !lista.length && <p className="px-4 pb-4 text-sm text-muted-foreground">
      {chiuse ? t("Nessuna attività chiusa.") : t("Nessuna attività aperta.")}
    </p>}
    {!!lista.length && <div className="flex flex-wrap items-center gap-2 px-4 pb-3 text-xs">
      {!chiuse && [["all","Tutte"],["mine","In carico a me"],["free","Da assegnare"],["today","Oggi"],["late","Scadute"]].map(([key,label]) =>
        <button type="button" key={key} aria-pressed={view===key}
          className="min-h-8 rounded-full bg-muted/60 px-3 font-medium text-muted-foreground hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-primary/30"
          onClick={() => setView(key)}>{t(label)}
          <span aria-hidden className={cn("ms-2 font-semibold tabular-nums",key==="late" && results.some(e=>delay(e)>0) && "text-destructive")}>{results.filter(e=>matches(e,key)).length}</span>
        </button>)}
      <label className="relative ms-auto min-w-0 grow sm:max-w-xs">
        <Search aria-hidden className="absolute start-3 top-2.5 size-4 text-muted-foreground" />
        <input type="search" value={search} onChange={event => setSearch(event.target.value)}
          placeholder={t("Cerca attività o responsabile…")} aria-label={t("Cerca") + " · " + t("In questa pagina")}
          className="h-9 w-full rounded-md border bg-background pe-2 ps-9 text-sm" />
      </label>
      {!tipo && <select aria-label={t("Filtra per tipo")} value={kind} onChange={event => setKind(event.target.value)}
        className="h-9 rounded-md border bg-background px-2 text-sm">
        <option value="all">{t("Tutti i tipi")}</option>
        {Object.entries(types).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
      {(view !== "all" || search || kind !== "all") && <Button size="sm" variant="ghost" onClick={reset}>{t("Azzera filtri")}</Button>}
      {(paged || visible.length !== lista.length) && <span role="status" className="text-muted-foreground">{t("In questa pagina")} · {visible.length}/{lista.length}</span>}
    </div>}
    {!!lista.length && !visible.length && <p role="status" className="border-t p-6 text-center text-sm text-muted-foreground">{t("Nessuna corrispondenza in questa pagina")}</p>}
    {!!visible.length && <div className="eccezioni-lista">
      <div aria-hidden className="eccezioni-riga eccezioni-testa border-y bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground">
        <span>{t("Da verificare")}</span><span>{t("Motivo")}</span><span>{t("Responsabile")}</span>
        <span>{chiuse ? t("Stato") : t("Scadenza")}</span>
      </div>
      <ul className="divide-y">
        {visible.map(e => {
          const Icon = icons[e.tipo];
          const days = delay(e);
          const site = e.tipo === "cantiere";
          return <li key={e.id} className="eccezioni-riga px-4 py-3 text-sm hover:bg-muted/30">
            <div className="eccezioni-documento flex items-start gap-3">
              <span title={types[e.tipo]} className="rounded-lg bg-primary/5 p-2 text-primary"><Icon className="size-4" aria-hidden /></span>
              <div className="min-w-0">
                <p className="font-medium leading-5" dir="auto">{e.titolo}</p>
                {site ? <span className="text-xs text-muted-foreground">{(e.dati as RischioMateriale).commessa}</span>
                  : <RiferimentiFattura dati={e.dati as ControlloPagamento} />}
              </div>
            </div>
            <div className="eccezioni-motivo text-xs leading-5 [&>ul]:list-none [&>ul]:p-0 [&>ul]:text-xs">
              {site ? <MaterialeARischio dati={e.dati as RischioMateriale} />
                : <DettagliVerificaPagamento esito={e.dati as ControlloPagamento} />}
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <UserRound aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span>{e.nome_responsabile ?? t(GRUPPO[e.tipo])}</span>
            </div>
            <div className="text-xs tabular-nums">
              {chiuse ? <Badge variant="outline">{t("Chiusa")}</Badge> : <>
                <span className="font-medium">{e.scadenza ? formatDateIt(e.scadenza) : t("Senza data")}</span>
                {days > 0 && <p className="mt-0.5 font-medium text-destructive">{t(days === 1 ? "in ritardo di {n} giorno" : "{n} giorni di ritardo", {n: days})}</p>}
              </>}
            </div>
            <div className="eccezioni-azioni flex flex-wrap items-center gap-1">
              <Link className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary/5"
                to={site ? "/azienda/ordini/" + e.commessa_id : riepilogoFatturaHref(e.origine_id)}>
                {site ? t("Apri commessa") : t("Apri fattura")}<ArrowUpRight aria-hidden className="size-4" />
              </Link>
              {!chiuse && !solaLettura && e.responsabile !== user?.id && e.puo_prendere && <Button size="sm" variant="outline" className="h-8 whitespace-normal px-2 text-xs" disabled={prendi.isPending} onClick={() => prendi.mutate(e.id)}>
                {e.responsabile ? t("Riassegna a me") : t("Prendi in carico")}
              </Button>}
            </div>
          </li>;
        })}
      </ul>
    </div>}
    {paged && <div className="flex flex-wrap justify-end gap-2 border-t p-3">
      <Button size="sm" variant="outline" disabled={!offset} onClick={() => { setSearch(""); setOffset(x => x - 50); }}>{t("Indietro")}</Button>
      <Button size="sm" variant="outline" disabled={lista.length < 50} onClick={() => { setSearch(""); setOffset(x => x + 50); }}>{t("Avanti")}</Button>
    </div>}
  </section>;
}


function RiferimentiFattura({dati}: {dati: ControlloPagamento}) {
  const t = useT();
  const mancanti = dati.ddt?.filter(r => r.candidati === 0).length ?? 0;
  const ambigui = dati.ddt?.filter(r => r.candidati > 1).length ?? 0;
  return <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
    {dati.fornitore && <span dir="auto">{dati.fornitore}</span>}
    {dati.data && <span>{t("Data documento {data}", {data:formatDateIt(dati.data)})}</span>}
    {mancanti > 0 && <Badge variant="outline">{t("{n} DDT da reperire", {n:mancanti})}</Badge>}
    {ambigui > 0 && <Badge variant="outline">{t("{n} DDT con più corrispondenze", {n:ambigui})}</Badge>}
  </div>;
}
