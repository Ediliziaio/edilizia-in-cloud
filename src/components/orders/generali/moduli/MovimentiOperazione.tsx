/**
 * «Tutta l'operazione» nella scheda Cantiere della commessa generale (lotto B, 14/11/2026).
 *
 * Elenchi unici di rapportini, ordini, DDT e costi registrati sulla generale e sulle sue
 * figlie, con la colonna «Commessa». Sola lettura: il codice della commessa porta sulla
 * commessa, dove si registra e si modifica come sempre.
 */
import { eImmobiliare } from "@/lib/orders/commesseGenerali";
import { ArrowUpRight, BookOpen, Building2, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Clock, ListTree, PackageCheck, ReceiptText, Truck } from "lucide-react";
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { UniformSelect } from "@/components/ui/uniform-select";
import { formatCurrency } from "@/lib/formatters";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { useIsMobile } from "@/hooks/use-mobile";
import { REGISTRI_ORDINABILI, useMovimentiOperazione, type CostoOperazioneRiga, type OrdinamentiRegistri, type VistaOperazione } from "@/hooks/useMovimentiOperazione";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { TestaOrdinabile } from "@/components/tabelle/TestaOrdinabile";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import { leggiOrdinamento, ordinaPer, prossimoOrdinamento, scriviOrdinamento, type Ordinamento } from "@/lib/tabelle/ordinamento";
import { pagamentoCosto, type StatoPagamentoCosto } from "@/lib/orders/generali/pagamentoCosto";
import { useEdificiPriorita } from "@/hooks/useDettagliPrioritaOperazione";
import { useConsegneFasiOperazione } from "@/hooks/useMaterialiOperazione";
import { DDTStatusBadge, DDT_STATO_META } from "@/components/ddt/DDTStatusBadge";
import type { DDTStato } from "@/hooks/useDDTRicezione";
import { useArrivoBolle } from "@/hooks/useStatoConfermaBolle";
import { dataBreve } from "../piano/formato";
import { CronoprogrammaOperazione } from "./CronoprogrammaOperazione";
import { DaSeguireOperazione } from "./DaSeguireOperazione";
import { cn } from "@/lib/utils";
import { faseCompletata } from "@/lib/orders/schedaCommessa";
import { giornoLocale } from "@/lib/orders/cronoprogramma";
import { consegneFasi } from "@/lib/orders/generali/consegneFasi";
import {
  categoriaPriorita, paginaRegistro, periodoRegistro, REGISTRI_OPERAZIONE, RIGHE_REGISTRO,
  type CategoriaPriorita, type PagineRegistro, type PeriodoRegistro, type RegistroOperazione,
} from "@/lib/orders/generali/registroOperazione";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const DettaglioFaseOperazione = lazy(() => import("./DettaglioFaseOperazione"));

const ora = (t: string | null) => (t ? new Date(t).toLocaleString(intlCampo(), { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

/** 31/12/9999 è la convenzione per «pagamento non noto»: non è una data da mostrare. */
const ignoto = (d: string | null) => !!d && d.startsWith("9999");
/** «Fattura 202-FE - NUOVA CHIMICA SRL» con il fornitore già in colonna → «Fattura 202-FE». */
const senzaFornitore = (nome: string | null, fornitore: string) => {
  if (!nome || !fornitore || fornitore === "—") return nome;
  const coda = ` - ${fornitore}`;
  return nome.toLowerCase().endsWith(coda.toLowerCase()) ? nome.slice(0, -coda.length) : nome;
};

const parola = (s: string | null) => (s ? (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, " ") : "—");
const nomePersona = (a: { first_name: string | null; last_name: string | null } | null) =>
  a ? [a.first_name, a.last_name].filter(Boolean).join(" ") || "—" : "—";
const ESECUZIONE_FASE: Record<string, string> = {
  interna: "Interna",
  subappalto_fornitura_posa: "Ditta · fornitura e posa",
  subappalto_posa: "Ditta · solo posa",
  mista: "Mista",
};

export function MovimentiOperazione({
  riepilogo,
  vista,
  onApri,
  commessaId,
  onApriRapportino,
  onApriMateriali,
  azioni,
}: {
  riepilogo: RiepilogoGenerale;
  vista: VistaOperazione;
  /** Porta la scheda su quella commessa (generale o figlia). */
  onApri: (orderId: string, faseId?: string) => void;
  commessaId?: string;
  onApriRapportino: (orderId: string, rapportinoId: string) => void;
  onApriMateriali?: (orderId: string, faseId: string, articolo?: string) => void;
  azioni?: React.ReactNode;
}) {
  const t = useT();
  const g = riepilogo.generale;
  const [parametri, setParametri] = useSearchParams();
  const [faseEspansa, setFaseEspansa] = useState<string | null>(null);
  const registroDaRaggiungere = useRef<RegistroOperazione | null>(null);
  const registri = REGISTRI_OPERAZIONE[vista as keyof typeof REGISTRI_OPERAZIONE];
  const daSeguire = vista === "da-seguire";
  const lavorazioni = vista === "lavorazioni";
  const categoria = daSeguire ? categoriaPriorita(parametri.get("priorita"), riepilogo.permessi.costi && riepilogo.permessi.importi) : "tutte";
  const conEdifici = (lavorazioni || (daSeguire && categoria !== "cassa")) && !commessaId && eImmobiliare(g.modello);
  const chiaveEdificio = lavorazioni ? "lavorazioni-edificio" : "priorita-edificio";
  const telefono = useIsMobile();
  const edificiQuery = useEdificiPriorita(eImmobiliare(g.modello) &&
    (daSeguire || registri || (telefono && vista === "cronoprogramma")) ? g.id : undefined);
  const edifici = new Map<string, string[]>();
  const edificioPerCommessa = new Map<string, string>();
  for (const unita of edificiQuery.data ?? []) {
    if (!unita.edificio) continue;
    edificioPerCommessa.set(unita.order_id, unita.edificio);
    const gruppo = edifici.get(unita.edificio) ?? [];
    gruppo.push(unita.order_id);
    edifici.set(unita.edificio, gruppo);
  }
  const nomiEdifici = conEdifici ? [...edifici.keys()].sort((a, b) => a.localeCompare(b, "it", { numeric: true })) : [];
  const richiestoEdificio = conEdifici ? parametri.get(chiaveEdificio) : null;
  const edificio = richiestoEdificio && edifici.has(richiestoEdificio)
    ? { nome: richiestoEdificio, idCommesse: edifici.get(richiestoEdificio)! } : undefined;
  const attendeEdificio = !!richiestoEdificio && !edificiQuery.data;
  const paginaPriorita = categoria === "tutte" ? 1 : paginaRegistro(parametri.get("priorita-pagina"));
  const periodo = registri || daSeguire ? periodoRegistro(parametri) : { dal: "", al: "" };
  const pagine: PagineRegistro = {};
  for (const id of registri ?? []) pagine[id] = paginaRegistro(parametri.get(`mov-pagina-${id}`));
  if (categoria === "fasi" || categoria === "ordini" || categoria === "ddt" || categoria === "rapportini") pagine[categoria] = paginaPriorita;
  // Ogni elenco si ordina cliccando la testa di una colonna (07/12/2026): «?ordina-<elenco>=colonna»
  // o «-colonna». Le colonne del database valgono su tutte le pagine; il hook accetta solo
  // quelle ammesse, le altre (dati della fattura dei costi) si ordinano nella pagina.
  const ordinamentoDi = (id: RegistroOperazione) => leggiOrdinamento(parametri.get(`ordina-${id}`));
  const ordinamenti: OrdinamentiRegistri = {};
  if (!daSeguire) for (const id of registri ?? []) {
    const o = ordinamentoDi(id);
    if (o && REGISTRI_ORDINABILI[id]?.includes(o.chiave)) ordinamenti[id] = { colonna: o.chiave, crescente: o.crescente };
  }
  const { data, isLoading, isError, refetch } = useMovimentiOperazione(riepilogo, vista, commessaId, periodo, pagine, categoria,
    attendeEdificio ? { nome: richiestoEdificio!, idCommesse: [] } : edificio, ordinamenti);
  const ordina = (id: RegistroOperazione) => (chiave: string) => {
    const p = new URLSearchParams(parametri);
    const prossimo = scriviOrdinamento(prossimoOrdinamento(ordinamentoDi(id), chiave));
    if (prossimo) p.set(`ordina-${id}`, prossimo); else p.delete(`ordina-${id}`);
    p.delete(`mov-pagina-${id}`);
    setParametri(p, { replace: true });
  };
  const serveFabbisogno = !!onApriMateriali && (vista === "cronoprogramma" || (daSeguire && (categoria === "tutte" || categoria === "materiali")));
  const forniture = useConsegneFasiOperazione(g.id, commessaId, edificio?.nome, serveFabbisogno && !attendeEdificio);
  const oggi = giornoLocale(new Date().toISOString());
  const fasiConsegne = useMemo(() => data && forniture.data
    ? consegneFasi(forniture.data.materiali, forniture.data.coperture, data.fasi, oggi) : undefined, [data, forniture.data, oggi]);
  const avvisoMateriali = serveFabbisogno && forniture.isError
    ? <p role="status" className="border-t px-3 py-2 text-xs text-muted-foreground">{t("Disponibilità dei materiali non verificabile.")}{" "}
      <Button size="sm" variant="link" className="h-auto px-1" onClick={() => void forniture.refetch()}>{t("Riprova")}</Button></p>
    // isLoading, non isPending (07/12/2026): una lettura ferma restava «pending» e la scritta
    // «Controllo consegne e materiali…» non spariva più.
    : serveFabbisogno && forniture.isLoading
      ? <p role="status" className="border-t px-3 py-2 text-xs text-muted-foreground">{t("Controllo consegne e materiali…")}</p> : null;
  useEffect(() => {
    const id = registroDaRaggiungere.current;
    if (!data || isLoading || isError || !id) return;
    const registro = document.getElementById(`registro-operazione-${id}`);
    registroDaRaggiungere.current = null;
    registro?.focus({ preventScroll: true });
    registro?.scrollIntoView?.({ block: "start" });
  }, [data, isLoading, isError, parametri]);
  const cambiaPeriodo = (scelta: PeriodoRegistro) => {
    const p = new URLSearchParams(parametri);
    for (const key of ["dal", "al"] as const) {
      if (scelta[key]) p.set(`mov-${key}`, scelta[key]);
      else p.delete(`mov-${key}`);
    }
    for (const key of [...p.keys()]) if (key.startsWith("mov-pagina-")) p.delete(key);
    p.delete("priorita-pagina");
    setParametri(p, { replace: true });
  };
  const cambiaPagina = (registro: RegistroOperazione, pagina: number) => {
    registroDaRaggiungere.current = registro;
    const p = new URLSearchParams(parametri);
    if (pagina > 1) p.set(`mov-pagina-${registro}`, String(pagina));
    else p.delete(`mov-pagina-${registro}`);
    setParametri(p);
  };
  const impagina = (id: RegistroOperazione) => ({
    id,
    pagina: pagine[id] ?? 1,
    altre: data?.pagine?.[id]?.altre ?? false,
  });
  const cambiaCategoria = (tipo: CategoriaPriorita) => {
    const p = new URLSearchParams(parametri);
    if (tipo === "tutte") p.delete("priorita");
    else p.set("priorita", tipo);
    p.delete("priorita-pagina");
    setParametri(p, { replace: true });
  };
  const cambiaEdificio = (nome: string) => {
    const p = new URLSearchParams(parametri);
    if (nome) p.set(chiaveEdificio, nome);
    else p.delete(chiaveEdificio);
    p.delete(lavorazioni ? "mov-pagina-fasi" : "priorita-pagina");
    setFaseEspansa(null);
    setParametri(p, { replace: true });
  };
  const cambiaPaginaPriorita = (numero: number) => {
    const p = new URLSearchParams(parametri);
    if (numero > 1) p.set("priorita-pagina", String(numero));
    else p.delete("priorita-pagina");
    document.getElementById("cantiere-priorita")?.scrollIntoView?.({ block: "start" });
    setParametri(p);
  };
  const periodoControlli = (registri || daSeguire) && <PeriodoMovimenti key={`${periodo.dal}:${periodo.al}`} periodo={periodo}
    titolo={vista === "lavorazioni" ? t("Periodo previsto") : t("Periodo")} applica={cambiaPeriodo} />;
  const strumenti = <>
    {lavorazioni && nomiEdifici.length > 0 && <UniformSelect aria-label={t("Edificio delle lavorazioni")} className="h-8"
      value={edificio?.nome ?? ""} onChange={e => cambiaEdificio(e.target.value)}>
      <option value="">{t("Tutti gli edifici")}</option>
      {nomiEdifici.map(nome => <option value={nome} key={nome}>{nome}</option>)}
    </UniformSelect>}
    {periodoControlli}{azioni}
  </>;
  const pagina = (contenuto: React.ReactNode) => (
    <section aria-label={t("Movimenti dell’operazione")} className="space-y-2">{contenuto}</section>
  );
  const commesse = new Map<string, { codice: string | null; nome: string | null; generale: boolean }>([
    [g.id, { codice: g.codice, nome: g.nome, generale: true }],
    ...riepilogo.figlie.map((f) => [f.id, { codice: f.codice, nome: f.nome, generale: false }] as const),
  ]);
  const Commessa = ({ id }: { id: string }) => {
  const t = useT();
    const c = commesse.get(id);
    return (
      <button type="button" onClick={() => onApri(id)} className="flex max-w-56 items-center gap-1.5 whitespace-nowrap text-left hover:underline"
        title={[c?.codice, c?.nome].filter(Boolean).join(" · ") || t("Apri il cantiere di questa commessa")}>
        <span className="flex shrink-0 items-center gap-1.5 font-mono text-xs">
          {c?.codice ?? "—"}
          {c?.generale && <span className="rounded bg-sky-50 px-1 text-[10px] font-medium text-sky-800">{t("Generale")}</span>}
        </span>
        {!c?.generale && c?.nome && c.nome !== c.codice && <>
          <span aria-hidden="true" className="text-muted-foreground">·</span>
          <span className="truncate text-xs text-muted-foreground">{c.nome}</span>
        </>}
      </button>
    );
  };

  if (daSeguire) return pagina(<DaSeguireOperazione dati={data} riepilogo={riepilogo} commesse={commesse}
    periodoControlli={periodoControlli} edificioPerCommessa={edificioPerCommessa}
    categoria={categoria} periodo={periodo} pagina={paginaPriorita} scegliCategoria={cambiaCategoria} scegliPagina={cambiaPaginaPriorita}
    edifici={nomiEdifici}
    edificio={edificio?.nome ?? ""} scegliEdificio={cambiaEdificio}
    inCaricamento={isLoading || (attendeEdificio && edificiQuery.isLoading)} errore={isError || (attendeEdificio && edificiQuery.isError)}
    riprova={() => { if (attendeEdificio) void edificiQuery.refetch(); else void refetch(); }}
    apriFase={onApri} apriRapportino={onApriRapportino} consegneFasi={fasiConsegne} apriMateriali={onApriMateriali} avvisoMateriali={avvisoMateriali} />);
  if (isLoading || (attendeEdificio && edificiQuery.isLoading)) return pagina(<><div className="generale-registro-strumenti">{strumenti}</div><Skeleton className="h-64 w-full" /></>);
  if (isError || !data)
    return pagina(
      <><div className="generale-registro-strumenti">{strumenti}</div><div role="status" className="rounded-lg border p-6 text-sm">
        {t("Movimenti dell'operazione non disponibili.")}{" "}
        <button type="button" className="font-medium underline" onClick={() => void (attendeEdificio ? edificiQuery.refetch() : refetch())}>
          {t("Riprova")}
        </button>
      </div></>
    );

  if (vista === "cronoprogramma") return <CronoprogrammaOperazione riepilogo={riepilogo} fasi={data.fasi}
    rapportini={data.rapportiniCronoprogramma} onApri={onApri} onApriRapportino={onApriRapportino}
    edificioPerCommessa={edificioPerCommessa} edificiCaricamento={telefono && edificiQuery.isLoading}
    riprovaEdifici={telefono && edificiQuery.isError ? () => void edificiQuery.refetch() : undefined}
    consegne={fasiConsegne} onApriMateriali={onApriMateriali} avvisoMateriali={avvisoMateriali} />;

  const fornitore = (id: string | null) => (id ? data.fornitori[id] || "—" : "—");
  // «Esecuzione» vuota su tutte le fasi: la colonna non serve (07/12/2026).
  const conEsecuzione = data.fasi.some((f) => f.esecuzione && ESECUZIONE_FASE[f.esecuzione]);
  // «Completata il» solo se qualche fase lo è (07/12/2026): una colonna di trattini toglieva
  // spazio ai nomi delle fasi, che venivano tagliati.
  const conCompletamento = data.fasi.some((f) => !!f.completata_il);
  const quante = (n: number, una: string, tante: string) => t(n === 1 ? una : tante, { n: n.toLocaleString(intlCampo()) });
  // L'edificio come colonna degli elenchi, solo dove le unità hanno un edificio.
  const colonnaEdificio = edificioPerCommessa.size > 0 && {
    chiave: "edificio", etichetta: "Edificio", cella: (x: { order_id: string }) => edificioPerCommessa.get(x.order_id) ?? "—",
  };
  const v = vista;
  // La colonna «Commessa» solo se le righe arrivano da più commesse (07/12/2026): con tutto
  // sulla generale ripeteva «O-0002 · Generale» su ogni riga.
  const piuCommesse = new Set([
    ...data.rapportini, ...data.giornale, ...data.timbrature, ...data.mezzi, ...(data.subappalti ?? []),
    ...data.fasi, ...data.ordini, ...data.ddt, ...(data.costi ?? []),
  ].map((x) => x.order_id)).size > 1;

  return pagina(
    <>
      {v === "rapportini" && (
        <RegistroAColonne
          nome="rapportini"
          righe={data.rapportini}
          ordinamento={ordinamentoDi("rapportini")} onOrdina={ordina("rapportini")}
          icona={ClipboardList}
          titolo={t("Rapportini")}
          strumenti={strumenti}
          sintesi={`${quante(data.rapportini.length, "{n} rapportino", "{n} rapportini")} · ${t("{n} ore", { n: data.rapportini.reduce((s, x) => s + (x.ore_lavorate ?? 0), 0).toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) })}`}
          vuoto={t("Nessun rapportino sull'operazione. Per scriverne uno scegli la commessa in «Ambito».")}
          paginazione={impagina("rapportini")} onCambiaPagina={cambiaPagina}
          colonne={[
            { chiave: "data", etichetta: "Data", ordina: "data_lavoro", classe: "whitespace-nowrap", cella: (x) => dataBreve(x.data_lavoro) },
            piuCommesse && { chiave: "commessa", etichetta: "Commessa", cella: (x) => <Commessa id={x.order_id} /> },
            colonnaEdificio,
            { chiave: "chi", etichetta: "Chi", cella: (x) => nomePersona(x.autore) },
            { chiave: "lavori", etichetta: "Lavori", fissa: true, ordina: "descrizione_lavori", classe: "min-w-40 max-w-[22rem]", cella: (x) => (
              <button type="button" className="block max-w-full truncate text-left font-medium text-primary hover:underline"
                title={x.descrizione_lavori ?? undefined} onClick={() => onApriRapportino(x.order_id, x.id)}>
                {x.descrizione_lavori || t("Apri rapportino")}
              </button>) },
            { chiave: "ore", etichetta: "Ore", destra: true, ordina: "ore_lavorate", cella: (x) => (x.ore_lavorate ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) },
            { chiave: "straordinari", etichetta: "Straordinari", destra: true, ordina: "ore_straordinario", spentaDiSerie: !data.rapportini.some((x) => x.ore_straordinario),
              cella: (x) => x.ore_straordinario?.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) ?? "—" },
            { chiave: "foto", etichetta: "Foto", destra: true, cella: (x) => x.foto_urls?.length ?? 0 },
            { chiave: "stato", etichetta: "Stato", ordina: "stato",
              cella: (x) => <StatoRegistro tono={x.approvato ? "verde" : x.stato === "inviato" ? "arancio" : undefined}>{x.approvato ? t("Approvato") : parola(x.stato)}</StatoRegistro> },
            { chiave: "approvato_il", etichetta: "Approvato il", ordina: "approvato_at", classe: "whitespace-nowrap", cella: (x) => dataBreve(x.approvato_at) },
          ]}
        />
      )}

      {v === "rapportini" && (
        <Riquadro
          icona={BookOpen}
          titolo={t("Giornale dei lavori")}
          sintesi={quante(data.giornale.length, "{n} giornata", "{n} giornate")}
          vuoto={t("Nessuna giornata nel giornale dei lavori.")}
          righe={data.giornale.length}
          paginazione={impagina("giornale")} onCambiaPagina={cambiaPagina}
        >
          <thead>
            <tr><Th>{t("Data")}</Th>{piuCommesse && <Th>{t("Commessa")}</Th>}<Th>{t("Lavorazioni")}</Th><Th className="text-right">{t("Persone")}</Th><Th>{t("Stato")}</Th></tr>
          </thead>
          <tbody>
            {data.giornale.map((x) => (
              <tr key={x.id} className="border-t">
                <Td className="whitespace-nowrap">{dataBreve(x.data_lavori)}</Td>
                {piuCommesse && <Td><Commessa id={x.order_id} /></Td>}
                <Td className="max-w-[26rem] truncate" title={x.lavorazioni_eseguite ?? undefined}>{x.lavorazioni_eseguite || "—"}</Td>
                <Td className="text-right tabular-nums">{x.personale_presente ?? "—"}</Td>
                <Td>{parola(x.stato)}</Td>
              </tr>
            ))}
          </tbody>
        </Riquadro>
      )}

      {v === "squadre" && (
        <>
          <Riquadro
            icona={Clock}
            titolo={t("Timbrature")}
            strumenti={strumenti}
            sintesi={quante(data.timbrature.length, "{n} timbratura", "{n} timbrature")}
            vuoto={t("Nessuna timbratura sull'operazione.")}
            righe={data.timbrature.length}
            paginazione={impagina("timbrature")} onCambiaPagina={cambiaPagina}
          >
            <thead>
              <tr><Th>{t("Quando")}</Th>{piuCommesse && <Th>{t("Commessa")}</Th>}<Th>{t("Chi")}</Th><Th>{t("Tipo")}</Th></tr>
            </thead>
            <tbody>
              {data.timbrature.map((x) => (
                <tr key={x.id} className="border-t">
                  <Td className="whitespace-nowrap">{ora(x.timestamp_evento)}</Td>
                  {piuCommesse && <Td><Commessa id={x.order_id} /></Td>}
                  <Td>{nomePersona(x.persona)}</Td>
                  <Td>{parola(x.tipo)}</Td>
                </tr>
              ))}
            </tbody>
          </Riquadro>
          <Riquadro
            icona={Truck}
            titolo={t("Mezzi in cantiere")}
            sintesi={quante(data.mezzi.filter((x) => x.usato !== false).length, "{n} giornata di lavoro", "{n} giornate di lavoro")}
            vuoto={t("Nessuna giornata dei mezzi sull'operazione.")}
            righe={data.mezzi.length}
            paginazione={impagina("mezzi")} onCambiaPagina={cambiaPagina}
          >
            <thead>
              <tr><Th>{t("Giorno")}</Th>{piuCommesse && <Th>{t("Commessa")}</Th>}<Th>{t("Mezzo")}</Th><Th>{t("Usato")}</Th><Th className="text-right">{t("Contatore")}</Th></tr>
            </thead>
            <tbody>
              {data.mezzi.map((x) => (
                <tr key={x.id} className="border-t">
                  <Td className="whitespace-nowrap">{dataBreve(x.giorno)}</Td>
                  {piuCommesse && <Td><Commessa id={x.order_id} /></Td>}
                  <Td>{[x.mezzo?.nome, x.mezzo?.targa].filter(Boolean).join(" · ") || "—"}</Td>
                  <Td>{x.usato === false ? t("Fermo") : t("Sì")}</Td>
                  <Td className="text-right tabular-nums">{x.contatore ?? "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Riquadro>
          {riepilogo.permessi.costi && <Riquadro
            icona={Building2} titolo={t("Ditte e subappalti")}
            sintesi={quante(data.subappalti.length, "{n} contratto", "{n} contratti")}
            vuoto={t("Nessun subappalto registrato.")} righe={data.subappalti.length} paginazione={impagina("subappalti")} onCambiaPagina={cambiaPagina}>
            <thead><tr>{piuCommesse && <Th>{t("Commessa")}</Th>}<Th>{t("Ditta")}</Th><Th>{t("Contratto")}</Th><Th>{t("Lavori")}</Th><Th>{t("Stato")}</Th></tr></thead>
            <tbody>
              {data.subappalti.map(x => <tr key={x.id} className="border-t">
                {piuCommesse && <Td><Commessa id={x.order_id} /></Td>}
                <Td>{x.subappaltatori_sicurezza?.ragione_sociale ?? "—"}</Td>
                <Td>{x.numero_contratto ?? "—"}</Td>
                <Td className="max-w-xs truncate" title={x.descrizione_lavori ?? undefined}>{x.descrizione_lavori ?? "—"}</Td>
                <Td>{parola(x.stato)}</Td>
              </tr>)}
            </tbody>
          </Riquadro>}
        </>
      )}

      {v === "lavorazioni" && <RegistroAColonne
        nome="fasi"
        righe={data.fasi}
        ordinamento={ordinamentoDi("fasi")} onOrdina={ordina("fasi")}
        icona={ListTree} titolo={t("Fasi e avanzamento")}
        strumenti={strumenti}
        sintesi={t("{fatte}/{totale} completate", { fatte: data.fasi.filter(faseCompletata).length, totale: data.fasi.length })}
        vuoto={t("Nessuna fase nel periodo selezionato. Apri il computo generale o un’unità per aggiungere lavorazioni.")}
        paginazione={impagina("fasi")} onCambiaPagina={cambiaPagina}
        classeRiga={(fase) => (faseEspansa === fase.id ? "bg-muted/40" : undefined)}
        colonne={[
          { chiave: "fase", etichetta: "Fase", fissa: true, ordina: "name", cella: (fase) => {
            const aperta = faseEspansa === fase.id;
            return <button type="button" className="flex max-w-72 items-center gap-1.5 rounded text-left font-medium hover:text-primary"
              title={fase.name} aria-expanded={aperta} aria-controls={aperta ? `fase-operazione-${fase.id}` : undefined}
              onClick={() => setFaseEspansa(aperta ? null : fase.id)}>
              <ChevronRight className={cn("size-3.5 shrink-0 text-primary", aperta && "rotate-90")} aria-hidden="true" />
              <span className="min-w-0 truncate">{fase.name}</span>
            </button>;
          } },
          piuCommesse && { chiave: "commessa", etichetta: "Commessa", cella: (fase) => <Commessa id={fase.order_id} /> },
          colonnaEdificio,
          { chiave: "esecuzione", etichetta: "Esecuzione", ordina: "esecuzione", spentaDiSerie: !conEsecuzione,
            cella: (fase) => fase.esecuzione && ESECUZIONE_FASE[fase.esecuzione] ? t(ESECUZIONE_FASE[fase.esecuzione]) : "—" },
          { chiave: "stato", etichetta: "Stato", ordina: "status", cella: (fase) => {
            const completata = faseCompletata(fase);
            return <><StatoRegistro tono={completata ? "verde" : fase.status === "in_corso" ? "blu" : undefined}>{completata ? t("Completata") : parola(fase.status)}</StatoRegistro>
              {/* Lo stesso ritardo che segnano «Da seguire» e il cronoprogramma (07/12/2026): qui la fase diceva solo «Da iniziare». */}
              {!completata && fase.end_date && fase.end_date < oggi
                ? <StatoRegistro tono="rosso">{t("Fine superata")}</StatoRegistro>
                : !completata && fase.status !== "in_corso" && fase.start_date && fase.start_date < oggi
                  ? <StatoRegistro tono="arancio">{t("Avvio in ritardo")}</StatoRegistro> : null}</>;
          } },
          { chiave: "avanzamento", etichetta: "Avanzamento", ordina: "percentuale", cella: (fase) => {
            const completata = faseCompletata(fase);
            const progresso = completata ? 100 : Math.max(0, Math.min(100, Number(fase.percentuale) || 0));
            return <div className="flex items-center gap-2">
              <Progress className="h-1.5 w-16 bg-muted" aria-label={t("Avanzamento {name}", { name: String(fase.name ?? "") })} value={progresso}
                indicatorClassName={cn("motion-reduce:transition-none", completata && "bg-emerald-600")} />
              <span className="tabular-nums">{progresso}%</span>
            </div>;
          } },
          { chiave: "dal", etichetta: "Dal", ordina: "start_date", classe: "whitespace-nowrap", cella: (fase) => dataBreve(fase.start_date) },
          { chiave: "al", etichetta: "Al", ordina: "end_date", classe: "whitespace-nowrap", cella: (fase) => dataBreve(fase.end_date) },
          // «Completata il» spenta finché nessuna fase lo è (07/12/2026): i trattini tagliavano i nomi.
          { chiave: "completata_il", etichetta: "Completata il", ordina: "completata_il", spentaDiSerie: !conCompletamento, classe: "whitespace-nowrap",
            cella: (fase) => dataBreve(fase.completata_il) },
          { chiave: "apri", etichetta: "", ancorata: "fine", cella: (fase) => (
            <button type="button" className="inline-flex size-6 items-center justify-center rounded text-primary hover:bg-muted"
              title={t("Apri scheda della fase")} aria-label={t("Apri {fase} · {commessa}", { fase: fase.name, commessa: commesse.get(fase.order_id)?.codice || t("Commessa") })}
              onClick={() => onApri(fase.order_id, fase.id)}>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </button>) },
        ]}
        dopoRiga={(fase, numeroColonne) => faseEspansa === fase.id && <tr id={`fase-operazione-${fase.id}`} className="bg-muted/25">
          <td colSpan={numeroColonne}>
            <Suspense fallback={<Skeleton className="h-20 w-full" />}>
              <DettaglioFaseOperazione fase={fase} vedeCosti={riepilogo.permessi.costi} vedeImporti={riepilogo.permessi.importi}
                apri={() => onApri(fase.order_id, fase.id)} />
            </Suspense>
          </td>
        </tr>}
      />}

      {v === "acquisti" && (
          <RegistroAColonne
            nome="ordini"
            righe={data.ordini}
            ordinamento={ordinamentoDi("ordini")} onOrdina={ordina("ordini")}
            icona={PackageCheck}
            titolo={t("Ordini ai fornitori")}
            strumenti={strumenti}
            sintesi={`${quante(data.ordini.length, "{n} ordine", "{n} ordini")}`}
            vuoto={t("Nessun ordine sull'operazione.")}
            paginazione={impagina("ordini")} onCambiaPagina={cambiaPagina}
            colonne={[
              { chiave: "data", etichetta: "Data", ordina: "issue_date", classe: "whitespace-nowrap", cella: (x) => dataBreve(x.issue_date) },
              piuCommesse && { chiave: "commessa", etichetta: "Commessa", cella: (x) => <Commessa id={x.order_id} /> },
              colonnaEdificio,
              { chiave: "numero", etichetta: "Numero", fissa: true, ordina: "oda_number", classe: "font-mono text-xs", cella: (x) => (
                <Link className="text-primary hover:underline" to={`/azienda/ordini-acquisto/${x.id}`}>{x.oda_number ?? t("Apri ordine")}</Link>) },
              { chiave: "fornitore", etichetta: "Fornitore", cella: (x) => fornitore(x.supplier_id) },
              { chiave: "rif", etichetta: "Rif. fornitore", ordina: "supplier_reference", cella: (x) => <TestoRegistro valore={x.supplier_reference} /> },
              { chiave: "consegna", etichetta: "Consegna prevista", ordina: "expected_delivery_date", classe: "whitespace-nowrap", cella: (x) => dataBreve(x.expected_delivery_date) },
              { chiave: "arrivo", etichetta: "Arrivo effettivo", ordina: "actual_delivery_date", classe: "whitespace-nowrap", cella: (x) => dataBreve(x.actual_delivery_date) },
              riepilogo.permessi.importi && { chiave: "totale", etichetta: "Totale", destra: true, ordina: "total", classe: "whitespace-nowrap",
                cella: (x) => x.total != null ? formatCurrency(x.total) : "—" },
              { chiave: "stato", etichetta: "Stato", ordina: "status",
                cella: (x) => <StatoRegistro tono={x.status === "ricevuto" ? "verde" : x.status === "parziale" ? "arancio" : "blu"}>{parola(x.status)}</StatoRegistro> },
            ]}
          />
      )}
      {v === "ddt" && (
          <RegistroAColonne
            nome="ddt"
            righe={data.ddt}
            ordinamento={ordinamentoDi("ddt")} onOrdina={ordina("ddt")}
            icona={PackageCheck} titolo={t("Bolle ricevute")} strumenti={strumenti}
            sintesi={quante(data.ddt.length, "{n} bolle", "{n} bolle")} vuoto={t("Nessuna bolla sull'operazione.")}
            paginazione={impagina("ddt")} onCambiaPagina={cambiaPagina}
            colonne={[
              { chiave: "arrivato", etichetta: "Arrivato il", ordina: "data_ricezione", classe: "whitespace-nowrap", cella: (x) => dataBreve(x.data_ricezione) },
              piuCommesse && { chiave: "commessa", etichetta: "Commessa", cella: (x) => <Commessa id={x.order_id} /> },
              colonnaEdificio,
              { chiave: "numero", etichetta: "Numero", fissa: true, ordina: "numero_ddt", classe: "font-mono text-xs", cella: (x) => (
                <Link className="text-primary hover:underline" to={`/azienda/ddt/${x.id}`}>{x.numero_ddt ?? t("Apri bolla")}</Link>) },
              { chiave: "fornitore", etichetta: "Fornitore", cella: (x) => fornitore(x.supplier_id) },
              { chiave: "ordine", etichetta: "Ordine", cella: (x) => x.purchase_order_id ? <Link className="text-primary hover:underline"
                to={`/azienda/ordini-acquisto/${x.purchase_order_id}`}>{x.purchase_orders?.oda_number ?? t("Apri OdA")}</Link> : t("Senza ordine") },
              { chiave: "destinazione", etichetta: "Destinazione", ordina: "destinazione", cella: (x) => parola(x.destinazione ?? null) },
              { chiave: "corriere", etichetta: "Corriere", ordina: "corriere", cella: (x) => <TestoRegistro valore={x.corriere} /> },
              { chiave: "ricevuto_da", etichetta: "Ricevuto da", ordina: "ricevuto_da_nome", cella: (x) => <TestoRegistro valore={x.ricevuto_da_nome} /> },
              { chiave: "stato", etichetta: "Stato", ordina: "stato", cella: (x) => x.stato && x.stato in DDT_STATO_META
                ? <StatoBolla id={x.id} stato={x.stato as DDTStato} haConsegne={!!x.consegne?.length} /> : parola(x.stato) },
            ]}
          />
      )}

      {v === "fatture" && data.costi && (
        <CostiOperazione
          costi={data.costi}
          fornitore={fornitore}
          commessa={piuCommesse ? (id) => <Commessa id={id} /> : null}
          strumenti={strumenti}
          sintesi={[
            quante(data.costi.length, "{n} costo registrato", "{n} costi registrati"),
            // Il totale (07/12/2026), solo quando l'elenco è tutto in questa pagina: con altre pagine
            // sarebbe la somma di una parte spacciata per il tutto.
            impagina("costi").pagina === 1 && !impagina("costi").altre && data.costi.some((x) => x.amount != null)
              ? t("totale {importo}", { importo: formatCurrency(data.costi.reduce((somma, x) => somma + (Number(x.amount) || 0), 0)) })
              : null,
          ].filter(Boolean).join(" · ")}
          paginazione={impagina("costi")} onCambiaPagina={cambiaPagina}
          oggi={oggi}
          ordinamento={ordinamentoDi("costi")}
          onOrdina={ordina("costi")}
        />
      )}
    </>
  );
}

/** Una colonna di un elenco del cantiere: come si chiama, come si disegna e su cosa si ordina. */
type ColonnaRegistro<T> = ColonnaTabella & {
  destra?: boolean;
  /** Colonna del database su cui si ordina (tutte le pagine) o chiave ordinata in pagina. */
  ordina?: string;
  cella: (x: T) => React.ReactNode;
  classe?: string;
};

/**
 * Un elenco del cantiere con le colonne scelte da chi guarda (07/12/2026): pulsante «Colonne»
 * nella testa del riquadro, intestazioni che ordinano. La scelta resta per persona e azienda
 * (`useColonneTabella`), con un nome per elenco.
 */
function RegistroAColonne<T extends { id: string }>({
  nome, colonne: def, righe, ordinamento, onOrdina, dopoRiga, classeRiga,
  icona, titolo, sintesi, strumenti, vuoto, paginazione, onCambiaPagina,
}: {
  nome: string;
  colonne: (ColonnaRegistro<NoInfer<T>> | false | null | undefined)[];
  righe: T[];
  ordinamento: Ordinamento | null;
  onOrdina: (chiave: string) => void;
  /** Una riga in più sotto quella dell'elemento (il dettaglio della fase aperta). */
  dopoRiga?: (x: T, colonne: number) => React.ReactNode;
  classeRiga?: (x: T) => string | undefined;
  icona: typeof ClipboardList;
  titolo: string;
  sintesi: string;
  strumenti?: React.ReactNode;
  vuoto: string;
  paginazione: { id: RegistroOperazione; pagina: number; altre: boolean };
  onCambiaPagina: (id: RegistroOperazione, pagina: number) => void;
}) {
  const t = useT();
  const definite = def.filter((c): c is ColonnaRegistro<T> => !!c);
  // La forma delle colonne (non le celle) decide la preferenza: si ricalcola solo se cambia.
  const firma = definite.map((c) => `${c.chiave}:${c.fissa ? 1 : 0}${c.spentaDiSerie ? 1 : 0}${c.ancorata ?? ""}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const forma = useMemo<ColonnaTabella[]>(() => definite.map(({ chiave, etichetta, fissa, spentaDiSerie, ancorata }) => ({ chiave, etichetta, fissa, spentaDiSerie, ancorata })), [firma]);
  const scelta = useColonneTabella(`cantiere_${nome}`, forma);
  const perChiave = new Map(definite.map((c) => [c.chiave, c]));
  const visibili = scelta.colonne.map((c) => perChiave.get(c.chiave)).filter((c): c is ColonnaRegistro<T> => !!c);
  return (
    <Riquadro icona={icona} titolo={titolo} sintesi={sintesi} vuoto={vuoto} righe={righe.length}
      strumenti={righe.length > 0 ? <>{strumenti}<SceltaColonne colonne={scelta} compatto={!!strumenti} /></> : strumenti}
      paginazione={paginazione} onCambiaPagina={onCambiaPagina}>
      <thead>
        <tr>
          {visibili.map((c) => c.ancorata === "fine" && !c.etichetta
            ? <th key={c.chiave} scope="col"><span className="sr-only">{t("Apri")}</span></th>
            : <TestaOrdinabile key={c.chiave} chiave={c.ordina ?? c.chiave} etichetta={t(c.etichetta)} destra={c.destra}
              ordinamento={ordinamento} onOrdina={c.ordina ? onOrdina : undefined} className="whitespace-nowrap" />)}
        </tr>
      </thead>
      <tbody>
        {righe.map((x) => (
          <Fragment key={x.id}>
            <tr className={cn("border-t", classeRiga?.(x))}>
              {visibili.map((c) => (
                <Td key={c.chiave} className={cn(c.destra && "text-right tabular-nums", c.classe)}>{c.cella(x)}</Td>
              ))}
            </tr>
            {dopoRiga?.(x, visibili.length)}
          </Fragment>
        ))}
      </tbody>
    </Riquadro>
  );
}

/** Chiavi dei costi che si ordinano nella pagina: vengono dalla fattura collegata, non dal costo. */
const COSTI_ORDINATI_IN_PAGINA = ["data_fattura", "numero", "totale", "pagato", "residuo", "stato_pagamento", "scadenza"];

const STATO_COSTO: Record<StatoPagamentoCosto, { tono: "verde" | "arancio" | "rosso" | "blu"; ordine: number }> = {
  scaduto: { tono: "rosso", ordine: 0 }, parziale: { tono: "arancio", ordine: 1 }, da_pagare: { tono: "blu", ordine: 2 }, pagato: { tono: "verde", ordine: 3 },
};

/**
 * I costi e le fatture dei fornitori (07/12/2026). Prima la data della fattura, poi chi, cosa,
 * quanto, e lo stato del pagamento con pagato e residuo: data, totale con IVA e rate vengono
 * dalla fattura ricevuta collegata (`pagamentoCosto`).
 */
function CostiOperazione({
  costi, fornitore, commessa, strumenti, sintesi, paginazione, onCambiaPagina, oggi, ordinamento, onOrdina,
}: {
  costi: CostoOperazioneRiga[];
  fornitore: (id: string | null) => string;
  /** Null se le righe vengono tutte dalla stessa commessa: la colonna non serve. */
  commessa: ((id: string) => React.ReactNode) | null;
  strumenti: React.ReactNode;
  sintesi: string;
  paginazione: { id: RegistroOperazione; pagina: number; altre: boolean };
  onCambiaPagina: (id: RegistroOperazione, pagina: number) => void;
  oggi: string;
  ordinamento: Ordinamento | null;
  onOrdina: (chiave: string) => void;
}) {
  const t = useT();
  const pag = new Map(costi.map((x) => [x.id, pagamentoCosto(x, oggi)]));
  const p = (x: CostoOperazioneRiga) => pag.get(x.id)!;
  const vuota = (f: (x: CostoOperazioneRiga) => unknown) => !costi.some((x) => { const v = f(x); return v !== null && v !== undefined && v !== ""; });
  const numero = (x: CostoOperazioneRiga) => x.fattura?.numero_fattura || x.documento_riferimento || null;
  // Le chiavi che vengono dalla fattura si ordinano qui, sulla pagina; le altre nel database.
  // Senza una scelta, i più recenti per data della fattura: è la prima cosa che si cerca.
  const inPagina = !ordinamento ? { chiave: "data_fattura", crescente: false }
    : COSTI_ORDINATI_IN_PAGINA.includes(ordinamento.chiave) ? ordinamento : null;
  // «Fattura 2820» con il numero già in colonna non dice niente: la descrizione parte spenta
  // se su tutte le righe è solo quello.
  const descrizione = (x: CostoOperazioneRiga) => senzaFornitore(x.name, fornitore(x.supplier_id)) || null;
  const soloNumero = costi.every((x) => { const n = numero(x); const d = descrizione(x); return !d || (!!n && d.replace(/^fattura\s+/i, "") === n); });
  const righe = ordinaPer(costi, inPagina, (x, chiave) => {
    const v = p(x);
    switch (chiave) {
      case "data_fattura": return v.dataFattura;
      case "numero": return numero(x);
      case "totale": return v.totale;
      case "pagato": return v.pagato;
      case "residuo": return v.residuo;
      case "stato_pagamento": return STATO_COSTO[v.stato].ordine;
      case "scadenza": return v.scadenza;
      default: return null;
    }
  });
  const euroCella = (n: number | null) => (n === null ? "—" : formatCurrency(n));
  const colonne: (ColonnaRegistro<CostoOperazioneRiga> | false)[] = [
    { chiave: "data_fattura", etichetta: "Data fattura", ordina: "data_fattura", classe: "whitespace-nowrap", cella: (x) => dataBreve(p(x).dataFattura) },
    { chiave: "numero", etichetta: "N. fattura", ordina: "numero", classe: "whitespace-nowrap", spentaDiSerie: vuota(numero),
      cella: (x) => <span className="block max-w-36 truncate" title={numero(x) ?? undefined}>{numero(x) ?? "—"}</span> },
    !!commessa && { chiave: "commessa", etichetta: "Commessa", cella: (x) => commessa(x.order_id) },
    { chiave: "fornitore", etichetta: "Fornitore", fissa: true,
      cella: (x) => <span className="block max-w-[16rem] truncate" title={fornitore(x.supplier_id)}>{fornitore(x.supplier_id)}</span> },
    { chiave: "name", etichetta: "Descrizione", ordina: "name", spentaDiSerie: soloNumero, cella: (x) => {
      const testo = descrizione(x) || "—";
      return <span className="block max-w-[18rem] truncate" title={x.name ?? undefined}>{testo}</span>;
    } },
    { chiave: "category", etichetta: "Categoria", ordina: "category", spentaDiSerie: vuota((x) => x.category),
      cella: (x) => <span className="block max-w-[12rem] truncate" title={x.category ?? undefined}>{parola(x.category ?? null)}</span> },
    { chiave: "cost_type", etichetta: "Tipo di costo", spentaDiSerie: true, cella: (x) => parola(x.cost_type ?? null) },
    { chiave: "amount", etichetta: "Imponibile", destra: true, ordina: "amount", classe: "whitespace-nowrap",
      cella: (x) => x.amount != null ? formatCurrency(x.amount) : "—" },
    { chiave: "iva", etichetta: "IVA", destra: true, spentaDiSerie: true, classe: "whitespace-nowrap",
      cella: (x) => x.fattura?.iva_totale != null ? formatCurrency(x.fattura.iva_totale) : x.vat_rate != null ? `${x.vat_rate}%` : "—" },
    { chiave: "totale", etichetta: "Totale fattura", destra: true, ordina: "totale", classe: "whitespace-nowrap",
      spentaDiSerie: !costi.some((x) => x.fattura), cella: (x) => <span className="font-medium">{euroCella(p(x).totale)}</span> },
    { chiave: "stato_pagamento", etichetta: "Stato", ordina: "stato_pagamento", classe: "whitespace-nowrap", cella: (x) => {
      const v = p(x);
      const testo = v.stato === "pagato"
        ? (v.pagatoIl ? t("Pagato il {data}", { data: dataBreve(v.pagatoIl) }) : t("Pagato"))
        : v.stato === "parziale" ? t("Pagato in parte")
          : v.stato === "scaduto" ? t("Scaduta il {data}", { data: dataBreve(v.scadenza) })
            // 31/12/9999 vuol dire «scadenza non nota»: non è una data.
            : ignoto(x.due_date) && !v.scadenza ? t("Scadenza da indicare")
              : v.scadenza ? t("Scade il {data}", { data: dataBreve(v.scadenza) }) : t("Da pagare");
      return <StatoRegistro tono={STATO_COSTO[v.stato].tono}>{testo}</StatoRegistro>;
    } },
    { chiave: "pagato", etichetta: "Pagato", destra: true, ordina: "pagato", classe: "whitespace-nowrap",
      cella: (x) => p(x).pagato > 0 ? formatCurrency(p(x).pagato) : <span className="text-muted-foreground/60">—</span> },
    { chiave: "residuo", etichetta: "Residuo", destra: true, ordina: "residuo", classe: "whitespace-nowrap", cella: (x) => {
      const v = p(x);
      return v.residuo > 0.005
        ? <span className={cn("font-medium", v.stato === "scaduto" ? "text-destructive" : "text-orange-800")}>{formatCurrency(v.residuo)}</span>
        : <span className="text-muted-foreground/60">—</span>;
    } },
    { chiave: "scadenza", etichetta: "Scadenza", ordina: "scadenza", spentaDiSerie: true, classe: "whitespace-nowrap", cella: (x) => dataBreve(p(x).scadenza) },
    { chiave: "payment_method", etichetta: "Modo di pagamento", spentaDiSerie: true, cella: (x) => parola(x.payment_method ?? null) },
    { chiave: "mese_competenza", etichetta: "Competenza", spentaDiSerie: true,
      cella: (x) => x.mese_competenza ? x.mese_competenza.slice(0, 7).split("-").reverse().join("/") : "—" },
    { chiave: "notes", etichetta: "Note", spentaDiSerie: true,
      cella: (x) => <span className="block max-w-[16rem] truncate" title={x.notes ?? undefined}>{x.notes || "—"}</span> },
    { chiave: "allegato_nome", etichetta: "Allegato", spentaDiSerie: true,
      cella: (x) => <span className="block max-w-[12rem] truncate" title={x.allegato_nome ?? undefined}>{x.allegato_nome || "—"}</span> },
  ];
  const residuoTotale = costi.reduce((s, x) => s + p(x).residuo, 0);
  return (
    <RegistroAColonne nome="costi" colonne={colonne} righe={righe} ordinamento={ordinamento} onOrdina={onOrdina}
      icona={ReceiptText} titolo={t("Costi e fatture dei fornitori")}
      sintesi={residuoTotale > 0.005 ? `${sintesi} · ${t("da pagare {importo}", { importo: formatCurrency(residuoTotale) })}` : sintesi}
      strumenti={strumenti} vuoto={t("Nessun costo sull'operazione.")} paginazione={paginazione} onCambiaPagina={onCambiaPagina} />
  );
}

function PeriodoMovimenti({ periodo, titolo, applica }: { periodo: PeriodoRegistro; titolo: string; applica: (p: PeriodoRegistro) => void }) {
  const t = useT();
  const telefono = useIsMobile();
  const filtri = (
    <form aria-label={t("Periodo dei movimenti")} className="generale-registro-periodo"
      onSubmit={event => {
        event.preventDefault();
        const dati = new FormData(event.currentTarget);
        const dal = String(dati.get("dal") ?? "");
        const al = String(dati.get("al") ?? "");
        if (dal && al && dal > al) {
          const fine = event.currentTarget.elements.namedItem("al") as HTMLInputElement;
          fine.setCustomValidity(t("La data finale deve essere uguale o successiva a quella iniziale."));
          fine.reportValidity();
          return;
        }
        applica(periodoRegistro(new URLSearchParams({ "mov-dal": dal, "mov-al": al })));
      }}>
      <span className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
        <CalendarDays className="size-3.5 text-primary" aria-hidden="true" /> <span>{titolo}</span>
      </span>
      <label>
        {t("Dal")} <Input type="date" name="dal" aria-label={t("Movimenti dal")} defaultValue={periodo.dal}
          onChange={e => (e.currentTarget.form?.elements.namedItem("al") as HTMLInputElement | null)?.setCustomValidity("")} />
      </label>
      <label>
        {t("Al")} <Input type="date" name="al" aria-label={t("Movimenti al")} defaultValue={periodo.al}
          onChange={e => e.currentTarget.setCustomValidity("")} />
      </label>
      <Button size="sm" type="submit" variant="outline" className="h-8">{t("Applica")}</Button>
      {(periodo.dal || periodo.al) && <Button size="sm" type="button" variant="ghost" className="h-8"
        onClick={() => applica({ dal: "", al: "" })}>{t("Tutto il periodo")}</Button>}
    </form>
  );
  if (!telefono) return filtri;
  return <details className="generale-periodo-mobile">
    <summary>
      <CalendarDays className="size-4 text-primary" aria-hidden="true" />
      <span>{titolo}</span>
      {(periodo.dal || periodo.al) && <span className="ml-auto text-xs tabular-nums text-muted-foreground">
        {periodo.dal && periodo.al ? `${dataBreve(periodo.dal)} – ${dataBreve(periodo.al)}`
          : periodo.dal ? t("Dal {data}", { data: String(dataBreve(periodo.dal) ?? "") }) : t("Fino al {valore}", { valore: String(dataBreve(periodo.al!) ?? "") })}
      </span>}
    </summary>
    {filtri}
  </details>;
}

function Riquadro({
  icona: Icona,
  titolo,
  sintesi,
  strumenti,
  vuoto,
  righe,
  paginazione,
  onCambiaPagina,
  children,
}: {
  icona: typeof ClipboardList;
  titolo: string;
  sintesi: string;
  strumenti?: React.ReactNode;
  vuoto: string;
  righe: number;
  paginazione: { id: RegistroOperazione; pagina: number; altre: boolean };
  onCambiaPagina: (id: RegistroOperazione, pagina: number) => void;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div id={`registro-operazione-${paginazione.id}`} tabIndex={-1} aria-label={titolo} className="scroll-mt-4 overflow-hidden rounded-xl border bg-card">
      <header className="generale-registro-header">
        <div className="generale-registro-intestazione">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <Icona className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            {titolo}
          </h3>
          <span className="text-xs text-muted-foreground">{sintesi}{paginazione.altre || paginazione.pagina > 1 ? ` ${t("in questa pagina")}` : ""}</span>
        </div>
        {strumenti && <div className="generale-registro-strumenti">{strumenti}</div>}
      </header>
      {righe === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">{vuoto}</p>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label={titolo} className="generale-registro-tabella">{children}</table>
        </div>
      )}
      {(paginazione.pagina > 1 || paginazione.altre) && (
        <nav aria-label={t("Pagine di {titolo}", { titolo: String(titolo ?? "") })} className="generale-registro-pagine flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1">
          <span className="text-xs tabular-nums text-muted-foreground">
            {righe > 0 ? t("Pagina {pagina} · Righe {da}–{a}", { pagina: paginazione.pagina, da: (paginazione.pagina - 1) * RIGHE_REGISTRO + 1, a: (paginazione.pagina - 1) * RIGHE_REGISTRO + righe }) : t("Pagina {pagina}", { pagina: paginazione.pagina })}
          </span>
          <div className="flex gap-1">
            {righe === 0 && paginazione.pagina > 1 && <Button type="button" variant="ghost" size="sm" className="h-8"
              onClick={() => onCambiaPagina(paginazione.id, 1)}>{t("Prima pagina")}</Button>}
            <Button type="button" variant="outline" size="sm" className="h-8" disabled={paginazione.pagina <= 1}
              onClick={() => onCambiaPagina(paginazione.id, paginazione.pagina - 1)}><ChevronLeft className="size-4" aria-hidden="true" /> {t("Indietro")}</Button>
            <Button type="button" variant="outline" size="sm" className="h-8" disabled={!paginazione.altre}
              onClick={() => onCambiaPagina(paginazione.id, paginazione.pagina + 1)}>{t("Avanti")} <ChevronRight className="size-4" aria-hidden="true" /></Button>
          </div>
        </nav>
      )}
    </div>
  );
}

/** In testata resta «atteso» anche a merce confermata: lo stato si dice come nell'elenco delle bolle. */
function StatoBolla({ id, stato, haConsegne }: { id: string; stato: DDTStato; haConsegne: boolean }) {
  return <DDTStatusBadge stato={stato} arrivo={useArrivoBolle().arrivoDi(id, haConsegne)} size="sm" />;
}

function StatoRegistro({ children, tono }: { children: React.ReactNode; tono?: "blu" | "verde" | "arancio" | "rosso" }) {
  return <span className="generale-registro-stato" data-tono={tono}>{children}</span>;
}

function TestoRegistro({ valore }: { valore?: string | null }) {
  return <span className="block max-w-32 truncate" title={valore || undefined}>{valore || "—"}</span>;
}

const Th = ({ children, className }: { children?: React.ReactNode; className?: string }) => (
  <th scope="col" className={cn("text-left", className)}>{children}</th>
);
const Td = ({ children, className, title }: { children?: React.ReactNode; className?: string; title?: string }) => (
  <td className={className} title={title}>
    {children}
  </td>
);
