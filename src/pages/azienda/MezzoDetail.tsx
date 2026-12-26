import { TestataScheda } from "@/components/orders/TestataScheda";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { ContestoSchedaCommessa } from "@/components/sicurezza/ContestoSchedaCommessa";
/**
 * /azienda/mezzi/:id — scheda del mezzo o dell'attrezzatura: foto, dati e chi
 * lo ha in carico in testa, costo annuo stimato, attrezzi a bordo; poi
 * scadenze, tagliandi o manutenzioni, foto, storico (assegnazioni e letture del
 * QR) e segnalazioni dal campo. Le attrezzature a quantità (ponteggi,
 * transenne) hanno i montaggi sui cantieri. Aperta da una scansione
 * (?da=qr), propone di segnarla in magazzino con un tocco.
 */
import { lazy, Suspense, useContext, useMemo, useState } from "react";
import { ViaggiMezzoWorkspace } from "@/components/mezzi/ViaggiMezzoWorkspace";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, ArrowLeft, Euro, Eye, Gauge, HardHat, Layers, List, Loader2, Map, MapPin, Package, Pencil, QrCode, ScanLine, Tag, Trash2, User, Warehouse, Wrench, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useMezziAuthorization } from "@/hooks/useMezziAuthorization";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import {
  useAzioneAttrezzo, useCopertineMezzi, useEliminaMezzo, useMezzi, useMezziCategorie, useMezziDisponibilita,
  useMezziScadenze, useMezzo, useMezzoDocumenti, useMezzoManutenzioni, useMezzoSegnalazioni, useUltimeViste,
} from "@/hooks/useMezzi";
import { MezzoFormDialog } from "@/components/mezzi/MezzoFormDialog";
import { MezzoDocumentiSection } from "@/components/mezzi/MezzoDocumentiSection";
import { MezzoManutenzioniSection } from "@/components/mezzi/MezzoManutenzioniSection";
import { PedaggiCarburanteMezzo } from "@/components/mezzi/PedaggiCarburanteMezzo";
import { MezzoFattureSection } from "@/components/mezzi/MezzoFattureSection";
import { MezzoCostoOrario } from "@/components/mezzi/MezzoCostoOrario";
import { MezzoFotoSection } from "@/components/mezzi/MezzoFotoSection";
import { MezzoStoricoSection } from "@/components/mezzi/MezzoStoricoSection";
import { MezzoUsoCantieri } from "@/components/mezzi/MezzoUsoCantieri";
import { MezzoSegnalazioniSection } from "@/components/mezzi/MezzoSegnalazioniSection";
import { MezzoMontaggiSection } from "@/components/mezzi/MezzoMontaggiSection";
import { MezzoScansioniSection } from "@/components/mezzi/MezzoScansioniSection";
import { EtichetteQrDialog } from "@/components/mezzi/EtichetteQrDialog";
import { IconaMezzo } from "@/components/mezzi/IconaMezzo";
import { LinguetteFiltro } from "@/components/mezzi/LinguetteFiltro";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  TIPI_CON_TARGA, classeDi, costoAnnuoMezzo, descriviScadenza, formatContatore, formatData,
  formatQuantita, giornoItaliano, mezzoHaRegistroViaggi, oggiIso, possessoLabel, statoMezzo, tipoMezzoLabel,
} from "@/types/mezzi";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const ORA = new Intl.DateTimeFormat(intlCampo(), { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
const StoricoPercorsiMezzo = lazy(() => import("@/components/mezzi/StoricoPercorsiMezzo"));
const CarburanteMezzo = lazy(() => import("@/components/mezzi/CarburanteMezzo"));

/** Un avviso della scheda: una riga, si tocca e porta dove si sistema. */
const AVVISO = "tap-compact inline-flex h-8 max-w-full items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium";
const COLLEGAMENTO = "text-orange-700 hover:underline dark:text-orange-300";
const AVVISO_ROSSO = "border-red-200 bg-red-50 text-red-800 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200";

export default function MezzoDetail() {
  const t = useT();
  const schedaCommessa = useContext(ContestoSchedaCommessa);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const daQr = searchParams.get("da") === "qr";
  const companyId = useEffectiveCompanyId();
  const { effectiveCompany, company } = useAuth();
  const perms = usePermissions();
  const puoModificare = (perms.canEditMezzi || perms.isAdmin) && !perms.solaLettura;
  const azioniMezzi = useMezziAuthorization();

  const { data: mezzo, isLoading, error, refetch } = useMezzo(id);
  const { data: tutti = [] } = useMezzi();
  const { data: scadenze = [] } = useMezziScadenze();
  const { data: documenti = [] } = useMezzoDocumenti(id);
  const { data: manutenzioni = [] } = useMezzoManutenzioni(id);
  const { data: segnalazioni = [] } = useMezzoSegnalazioni(id);
  const { data: categorie = [] } = useMezziCategorie();
  const { data: disponibilita } = useMezziDisponibilita();
  const { data: ultimeViste } = useUltimeViste();
  const { data: copertine } = useCopertineMezzi(mezzo?.foto_path ? [mezzo.foto_path] : []);
  const elimina = useEliminaMezzo();
  const azione = useAzioneAttrezzo();

  const [modificaAperta, setModificaAperta] = useState(false);
  const [confermaElimina, setConfermaElimina] = useState(false);
  const [etichetta, setEtichetta] = useState(false);
  // Finché non si sceglie un tab, si apre sulle segnalazioni se ce n'è una da
  // vedere (ci si arriva dalla campanella), anche se arrivano dopo la scheda.
  const telefono = useIsMobile();
  const [tabScelto, setTabScelto] = useState<string | null>(null);

  const allarmi = useMemo(
    () =>
      scadenze
        .filter((s) => s.mezzo_id === id && (s.stato === "scaduto" || s.stato === "in_scadenza"))
        .sort((a, b) => (a.stato === b.stato ? 0 : a.stato === "scaduto" ? -1 : 1)),
    [scadenze, id],
  );
  const aBordo = useMemo(() => tutti.filter((m) => m.su_mezzo_id === id), [tutti, id]);
  const aperte = segnalazioni.filter((s) => s.tipo !== "km" && s.stato !== "chiusa").length;
  const costo = useMemo(
    () => (mezzo ? costoAnnuoMezzo(mezzo, documenti, manutenzioni, oggiIso()) : null),
    [mezzo, documenti, manutenzioni],
  );

  if (isLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (error || !mezzo || !companyId) {
    return (
      <div className="mx-auto max-w-md space-y-3 rounded-2xl border bg-card p-6 text-center">
        <p className="text-sm text-muted-foreground">
          {error ? t("Non riesco a caricare il mezzo.") : t("Questo mezzo non c'è più, o non è della tua azienda.")}
        </p>
        <div className="flex justify-center gap-2">
          {error && <Button variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button>}
          <Button asChild><Link to="/azienda/manodopera?tab=mezzi">{schedaCommessa ? t("Torna alla commessa") : t("Torna ai mezzi")}</Link></Button>
        </div>
      </div>
    );
  }

  const classe = mezzo.classe ?? classeDi(mezzo.tipo);
  const attrezzo = classe === "attrezzatura";
  const aQuantita = mezzo.gestione === "quantita";
  const elenco = attrezzo ? "/azienda/manodopera?tab=mezzi&vista=attrezzature" : "/azienda/manodopera?tab=mezzi";
  const categoria = mezzo.categoria_id ? categorie.find((c) => c.id === mezzo.categoria_id)?.nome ?? null : null;
  const disp = disponibilita?.get(mezzo.id);
  const ultimaVista = ultimeViste?.get(mezzo.id);
  const stato = statoMezzo(mezzo.stato);
  const fotoCopertina = mezzo.foto_path ? copertine?.get(mezzo.foto_path) : undefined;
  const sottotitolo = [
    attrezzo ? categoria ?? t("Attrezzatura") : t(tipoMezzoLabel(mezzo.tipo)),
    [mezzo.marca, mezzo.modello].filter(Boolean).join(" "),
    mezzo.anno ? String(mezzo.anno) : null,
    attrezzo ? t(possessoLabel(mezzo.possesso)) : null,
  ].filter(Boolean).join(" · ");
  // Di un attrezzo conta dov'è e quando è stato visto; il valore sta in testa, se non c'è un contaore.
  const valoreInTesta = attrezzo && !aQuantita && mezzo.contatore == null;
  const dettagli = [
    attrezzo ? null : t(possessoLabel(mezzo.possesso)),
    mezzo.valore_acquisto != null && !valoreInTesta ? (mezzo.data_acquisto ? t("acquistato a {valore} il {data}", { valore: formatCurrency(mezzo.valore_acquisto), data: formatData(mezzo.data_acquisto) }) : t("acquistato a {valore}", { valore: formatCurrency(mezzo.valore_acquisto) })) : null,
    mezzo.matricola ? (attrezzo ? t("n° di serie {matricola}", { matricola: mezzo.matricola }) : t("telaio/matricola {matricola}", { matricola: mezzo.matricola })) : null,
    mezzo.note,
  ].filter(Boolean).join(" · ");
  const dove = mezzo.su_mezzo_nome
    ? t("su {mezzo}", { mezzo: mezzo.su_mezzo_nome })
    : mezzo.assegnato_commessa ?? mezzo.assegnato_persona ?? t("in magazzino");
  const inMagazzino = !mezzo.assegnato_order_id && !mezzo.assegnato_hr_profilo_id && !mezzo.su_mezzo_id;
  const puoSpostare = puoModificare && !aQuantita && !TIPI_CON_TARGA.includes(mezzo.tipo);
  const haViaggi = mezzoHaRegistroViaggi(mezzo);
  const mostraMappaViaggi = searchParams.get("vista") === "mappa" && perms.canViewMezzi;
  const tabIniziale = aQuantita ? "montaggi" : aperte > 0 ? "segnalazioni" : attrezzo ? "storico" : "scadenze";
  const cambiaVistaViaggi = (mappa: boolean) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", "viaggi");
    if (mappa) next.set("vista", "mappa");
    else next.delete("vista");
    setSearchParams(next, { replace: true });
  };

  const chiudiBannerQr = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("da");
    setSearchParams(next, { replace: true });
  };

  const cella = "flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5 max-sm:px-2.5";

  const schedaAperta = tabScelto ?? (searchParams.get("tab") === "viaggi" && haViaggi ? "viaggi" : searchParams.get("tab") === "fatture" && perms.canViewCosts ? "fatture" : tabIniziale);

  // Per un attrezzo la prima domanda è «dov'è finito»: la sua storia sta davanti ai documenti.
  const storicoTab = { id: "storico", label: aQuantita ? t("Letture del QR") : attrezzo ? t("Spostamenti") : t("Assegnazioni e QR") };

  const targaEStato = <>
                {mezzo.targa && <span className="rounded border bg-white px-1.5 font-mono text-xs text-slate-700 dark:bg-card dark:text-muted-foreground">{mezzo.targa}</span>}
                {mezzo.codice && (
                  <span className="rounded border bg-white px-1.5 font-mono text-xs text-slate-500 dark:bg-card dark:text-muted-foreground" title={t("Codice dell'etichetta QR")}>{mezzo.codice}</span>
                )}
                <Badge variant="outline" className={`text-[11px] ${stato.cls}`}>{t(stato.label)}</Badge>
  </>;
  const caricatoSu = <>
              {mezzo.su_mezzo_id && mezzo.su_mezzo_nome && (
                <p className="mt-1 text-sm">
                  {t("Caricato su")}{" "}
                  <Link to={`/azienda/mezzi/${mezzo.su_mezzo_id}`} className="font-medium text-orange-700 hover:underline dark:text-orange-300">{mezzo.su_mezzo_nome}</Link>
                </p>
              )}
  </>;
  const azioniMezzo = <>
            <NuovaAttivitaCollegata kind="mezzi" id={mezzo.id} className="max-sm:h-8" />
            {puoModificare && <>
              {mezzo.codice && (
                <Button size="sm" variant="outline" onClick={() => setEtichetta(true)}>
                  <QrCode className="mr-1 h-4 w-4" />{t("Etichetta")}
                </Button>
              )}
              <Button size="sm" variant="outline" className="max-md:hidden" aria-label={t("Modifica")} onClick={() => setModificaAperta(true)}>
                <Pencil className="mr-1 h-4 w-4 " /><span>{t("Modifica")}</span>
              </Button>
              <Button size="sm" variant="ghost" className="text-destructive max-sm:h-8 max-sm:w-8 max-sm:p-0" onClick={() => setConfermaElimina(true)} aria-label={t("Elimina")}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </>}
  </>;

  // Da telefono sta sotto la barra delle schede: la barra è allo stesso posto in tutte le pagine.
  const riepilogo = (
      <div className="testata-pagina rounded-2xl border border bg-card p-3">
        {telefono ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">{targaEStato}<span>{sottotitolo}</span>{!attrezzo && caricatoSu}</div>
        ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-center gap-3 max-sm:flex-1 max-sm:basis-0 max-sm:gap-2.5">
            {/* La freccia sta qui, non su una riga sua. */}
            {!schedaCommessa && <Link to={elenco} title={attrezzo ? t("Attrezzature") : t("Mezzi")} aria-label={attrezzo ? t("Attrezzature") : t("Mezzi")}
              className="tap-compact -mr-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Link>}
            {fotoCopertina ? (
              <img
                src={fotoCopertina}
                alt={t("Foto di {nome}", { nome: String(mezzo.nome ?? "") })}
                className="h-16 w-20 shrink-0 rounded-xl border object-cover sm:h-14 sm:w-[4.5rem] max-sm:h-11 max-sm:w-14 max-sm:rounded-lg"
              />
            ) : (
              <span className="eic-workspace-icon eic-icona-pagina"><IconaMezzo tipo={mezzo.tipo} className="size-5" /></span>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold leading-tight tracking-tight text-foreground sm:text-xl">{mezzo.nome}</h1>
                {targaEStato}
              </div>
              <p className="mt-0.5 text-sm text-slate-500 max-sm:text-xs dark:text-muted-foreground">{sottotitolo}</p>
              {!attrezzo && caricatoSu}
            </div>
          </div>
          <div className="flex shrink-0 gap-2 max-sm:gap-1">
            {azioniMezzo}
          </div>
        </div>
        )}

        {/* Mobile: quattro dati in due colonne, senza icone. */}
        <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 xl:grid-cols-4 max-sm:mt-2 max-sm:grid-cols-2 max-sm:gap-1.5 max-sm:text-[13px]">
          {aQuantita ? (
            <>
              <div className={cella}>
                <Layers className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t("Totale")}</dt>
                  <dd className="truncate font-medium">{formatQuantita(mezzo.quantita_totale, mezzo.unita_misura)}</dd>
                </div>
              </div>
              <div className={cella}>
                <HardHat className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t("Montati")}</dt>
                  <dd className="truncate font-medium">
                    {formatQuantita(disp?.in_uso ?? 0, mezzo.unita_misura)}
                    {disp && disp.cantieri > 0 && <span className="font-normal text-muted-foreground"> · {disp.cantieri} {disp.cantieri === 1 ? t("cantiere") : t("cantieri")}</span>}
                  </dd>
                </div>
              </div>
              <div className={cella}>
                <Warehouse className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t("In magazzino")}</dt>
                  <dd className="truncate font-medium text-emerald-700 dark:text-emerald-300">{formatQuantita(disp?.disponibile ?? mezzo.quantita_totale, mezzo.unita_misura)}</dd>
                </div>
              </div>
            </>
          ) : attrezzo ? (
            <>
              <div className={cn(cella, "max-sm:col-span-2")}>
                {inMagazzino ? <Warehouse className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" /> : <MapPin className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />}
                <div className="min-w-0 flex-1">
                  <dt className="truncate text-xs text-muted-foreground">{t("Dov'è adesso")}</dt>
                  <dd className="truncate font-medium">
                    {inMagazzino ? t("In magazzino") : <>
                      {mezzo.su_mezzo_id && mezzo.su_mezzo_nome
                        ? <Link to={`/azienda/mezzi/${mezzo.su_mezzo_id}`} className={COLLEGAMENTO}>{t("Su {mezzo}", { mezzo: mezzo.su_mezzo_nome })}</Link>
                        : mezzo.assegnato_order_id && mezzo.assegnato_commessa
                          ? <Link to={`/azienda/ordini/${mezzo.assegnato_order_id}`} className={COLLEGAMENTO}>{mezzo.assegnato_commessa}</Link>
                          : null}
                      {mezzo.assegnato_persona && ((mezzo.su_mezzo_nome || mezzo.assegnato_commessa) ? ` · ${mezzo.assegnato_persona}` : t("Con {persona}", { persona: mezzo.assegnato_persona }))}
                    </>}
                  </dd>
                </div>
                {puoSpostare && !inMagazzino && (
                  <Button size="sm" variant="outline" className="h-8 shrink-0 gap-1 px-2 text-xs" disabled={azione.isPending}
                    onClick={() => azione.mutate({ mezzoId: mezzo.id, azione: "magazzino" }, { onSuccess: () => refetch() })}
                    aria-label={t("Riporta in magazzino")} title={t("Riporta in magazzino")}>
                    {azione.isPending ? <Loader2 className="size-4 animate-spin" /> : <Warehouse className="size-3.5" />}{t("Riporta")}
                  </Button>
                )}
              </div>
              <div className={cella}>
                <Eye className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t("Visto l'ultima volta")}</dt>
                  <dd className="truncate font-medium">
                    {ultimaVista ? t("{valore} alle {ORA}", { valore: formatData(giornoItaliano(ultimaVista)), ORA: String(ORA.format(new Date(ultimaVista)) ?? "") }) : <span className="font-normal text-muted-foreground">{t("Mai letto dal QR")}</span>}
                  </dd>
                </div>
              </div>
              <div className={cella}>
                {valoreInTesta ? <Tag className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" /> : <Gauge className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />}
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{valoreInTesta ? t("Pagato") : mezzo.contatore_unita === "ore" ? t("Contaore") : t("Contachilometri")}</dt>
                  <dd className="truncate font-medium">
                    {!valoreInTesta ? formatContatore(mezzo.contatore, mezzo.contatore_unita)
                      : mezzo.valore_acquisto != null ? <>
                        {formatCurrency(mezzo.valore_acquisto)}
                        {mezzo.data_acquisto && <span className="font-normal text-muted-foreground max-sm:hidden"> · {formatData(mezzo.data_acquisto)}</span>}
                      </> : <span className="font-normal text-muted-foreground">{t("Da segnare")}</span>}
                  </dd>
                </div>
              </div>
            </>
          ) : (
            <>
                <div className={cella}>
                  <Gauge className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{mezzo.contatore_unita === "ore" ? t("Contaore") : t("Contachilometri")}</dt>
                    <dd className="truncate font-medium">
                      {formatContatore(mezzo.contatore, mezzo.contatore_unita)}
                      {mezzo.contatore_aggiornato_il && (
                        <span className="font-normal text-muted-foreground max-sm:hidden">{" "}{t("· al {contatore_aggiornato_il}", { contatore_aggiornato_il: formatData(mezzo.contatore_aggiornato_il) })}</span>
                      )}
                    </dd>
                  </div>
                </div>
              <div className={cella}>
                <User className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t("In carico a")}</dt>
                  <dd className="truncate font-medium">{mezzo.assegnato_persona ?? t("Nessuno")}</dd>
                </div>
              </div>
              <div className={`${cella} ${costo && costo.totale > 0 ? "" : "max-sm:col-span-2"}`}>
                <HardHat className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t("Cantiere")}</dt>
                  <dd className="truncate font-medium">
                    {mezzo.assegnato_order_id && mezzo.assegnato_commessa ? (
                      <Link to={`/azienda/ordini/${mezzo.assegnato_order_id}`} className="text-orange-700 hover:underline dark:text-orange-300">
                        {mezzo.assegnato_commessa}
                      </Link>
                    ) : t("Nessuno")}
                  </dd>
                </div>
              </div>
            </>
          )}
          <div className={`${cella} ${costo && costo.totale > 0 ? "" : "max-sm:hidden"}`}>
            <Euro className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{t("Costa circa, in un anno")}</dt>
              <dd
                className="truncate font-medium"
                title={costo ? t(attrezzo ? "Assicurazione {documenti} · rate {rate} · manutenzioni ultimi 12 mesi {manutenzioni}" : "Assicurazione e bollo {documenti} · rate {rate} · manutenzioni ultimi 12 mesi {manutenzioni}", { documenti: formatCurrency(costo.documenti), rate: formatCurrency(costo.rate), manutenzioni: formatCurrency(costo.manutenzioni) }) : undefined}
              >
                {costo && costo.totale > 0 ? (
                  <>
                    {formatCurrency(costo.totale)}
                    <span className="font-normal text-muted-foreground max-sm:hidden">{" "}{t("· {alGiorno} al giorno", { alGiorno: formatCurrency(costo.alGiorno) })}</span>
                  </>
                ) : (
                  <span className="font-normal text-muted-foreground">{t("Segna importi e rate")}</span>
                )}
              </dd>
            </div>
          </div>
        </dl>

        {(allarmi.length > 0 || aperte > 0) && (
          // Quello che chiede di fare qualcosa: in fila, e un tocco porta alla scheda dove si sistema.
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t("Da sistemare")}>
            {aperte > 0 && (
              <li className="max-w-full">
                <button type="button" onClick={() => setTabScelto("segnalazioni")} className={cn(AVVISO, AVVISO_ROSSO)}>
                  <Wrench className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{aperte === 1 ? t("1 segnalazione dal campo da vedere") : t("{nGuasti} segnalazioni dal campo da vedere", { nGuasti: aperte })}</span>
                </button>
              </li>
            )}
            {allarmi.map((s) => (
              <li key={`${s.origine}-${s.riferimento_id}`} className="max-w-full">
                <button type="button" onClick={() => setTabScelto(s.origine === "manutenzione" ? "manutenzioni" : "scadenze")}
                  className={cn(AVVISO, s.stato === "scaduto" ? AVVISO_ROSSO : "border-orange-200 bg-orange-50 text-orange-800 hover:bg-orange-100 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-200")}>
                  <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{descriviScadenza(s)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {(dettagli || aBordo.length > 0) && (
          <div className={cn("mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", aBordo.length === 0 && "max-sm:hidden")}>
            {dettagli && <p className="max-sm:hidden">{dettagli}</p>}
            {aBordo.length > 0 && (
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <Package className="size-3.5" aria-hidden="true" />{t("A bordo:")}
                {aBordo.map((a, i) => (
                  <Link key={a.id} to={`/azienda/mezzi/${a.id}`} className="tap-compact font-medium text-foreground underline-offset-2 hover:text-orange-700 hover:underline">
                    {a.nome}{i < aBordo.length - 1 ? "," : ""}
                  </Link>
                ))}
              </p>
            )}
          </div>
        )}
      </div>
  );

  return (
    <div className="space-y-3">
      {telefono && <TestataScheda titolo={mezzo.nome} azioni={azioniMezzo}
        nuovo={puoModificare ? { etichetta: t("Modifica"), icona: Pencil, onClick: () => setModificaAperta(true) } : undefined} />}
      {daQr && (
        <div className="flex items-center gap-3 rounded-2xl border border-orange-200 bg-orange-50 p-3 max-sm:flex-wrap max-sm:gap-2 dark:border-orange-500/30 dark:bg-orange-500/10">
          <ScanLine className="h-5 w-5 shrink-0 text-orange-600 dark:text-orange-300" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-orange-950 dark:text-orange-200">
            <span className="font-semibold">{t("Letto dal QR.")}</span>{" "}
            {aQuantita ? t("Segna qui sotto i montaggi e i rientri.") : t("Risulta {dove}.", { dove: String(dove ?? "") })}
          </p>
          {puoSpostare && !inMagazzino && (
            <Button
              size="sm"
              className="shrink-0 gap-1.5 max-sm:flex-1"
              disabled={azione.isPending}
              onClick={() => azione.mutate({ mezzoId: mezzo.id, azione: "magazzino" }, { onSuccess: () => refetch() })}
            >
              {azione.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Warehouse className="h-4 w-4" />}
              {t("È in magazzino")}
            </Button>
          )}
          {puoSpostare && (
            <Button size="sm" variant="outline" className="shrink-0 bg-white dark:bg-card" onClick={() => setModificaAperta(true)}>{t("Sposta…")}</Button>
          )}
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={chiudiBannerQr} aria-label={t("Chiudi")}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {!telefono && riepilogo}

      <Tabs value={schedaAperta} onValueChange={setTabScelto} className="eic-workspace">
        {/* La stessa barra delle altre pagine; documenti e manutenzioni restano raggiungibili anche da telefono. */}
        <div className={telefono ? "eic-barra-fissa" : "eic-barra-fitta"}>
        <WorkspaceTabs label={t("Sezioni della scheda")} selected={schedaAperta} items={[
          ...(aQuantita ? [{ id: "montaggi", label: t("Montaggi") }] : []),
          ...(attrezzo && !aQuantita ? [storicoTab] : []),
          { id: "scadenze", label: attrezzo ? t("Documenti") : t("Scadenze") },
          ...(haViaggi ? [{ id: "viaggi", label: t("Viaggi e tratte") }] : []),
          { id: "manutenzioni", label: attrezzo ? t("Manutenzioni") : t("Tagliandi") },
          ...(perms.canViewCosts ? [{ id: "fatture", label: t("Fatture") }] : []),
          { id: "foto", label: t("Foto") },
          ...(!aQuantita ? [{ id: "uso", label: attrezzo ? t("Cantieri") : t("Cantieri e km") }] : []),
          ...(attrezzo && !aQuantita ? [] : [storicoTab]),
          { id: "segnalazioni", label: t("Segnalazioni"), badge: aperte > 0 ? aperte : undefined },
        ]} onCambia={setTabScelto} />
        </div>
        {telefono && <div className="mt-3">{riepilogo}</div>}
        {aQuantita && (
          <TabsContent value="montaggi" className="mt-3">
            <MezzoMontaggiSection
              mezzoId={mezzo.id}
              companyId={companyId}
              unita={mezzo.unita_misura ?? null}
              totale={Number(mezzo.quantita_totale ?? 0)}
              puoModificare={puoModificare}
            />
          </TabsContent>
        )}
        <TabsContent value="scadenze" className="mt-3">
          <MezzoDocumentiSection mezzoId={mezzo.id} companyId={companyId} puoModificare={puoModificare && azioniMezzi.modifica} targa={mezzo.targa} classe={classe} />
        </TabsContent>
        <TabsContent value="manutenzioni" className="mt-3">
          <MezzoManutenzioniSection
            onVaiDocumenti={()=>setTabScelto("scadenze")}
            mezzoId={mezzo.id}
            companyId={companyId}
            contatoreAttuale={mezzo.contatore}
            unita={mezzo.contatore_unita}
            puoModificare={puoModificare && azioniMezzi.manutenzione}
            classe={classe}
          />
        </TabsContent>
        {perms.canViewCosts && (
          <TabsContent value="fatture" className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_21rem]">
            {/* Le fatture a sinistra; a destra il costo di un'ora, che ne è il risultato. */}
            <div className="min-w-0 space-y-3">
              <MezzoFattureSection mezzoId={mezzo.id} puoModificare={puoModificare} ripartoCarburante={haViaggi && perms.canViewMezzi}
                cercabile={(mezzo.targa || mezzo.matricola || "").replace(/[^a-z0-9]/gi, "").length >= 6} />
              <PedaggiCarburanteMezzo mezzoId={mezzo.id} />
            </div>
            <MezzoCostoOrario mezzoId={mezzo.id} puoModificare={puoModificare} />
          </TabsContent>
        )}
        <TabsContent value="foto" className="mt-3">
          <MezzoFotoSection mezzoId={mezzo.id} copertina={mezzo.foto_path} puoModificare={puoModificare} />
        </TabsContent>
        {!aQuantita && (
          <TabsContent value="uso" className="mt-3">
            <MezzoUsoCantieri mezzoId={mezzo.id} tipo={mezzo.tipo} />
          </TabsContent>
        )}
        {haViaggi && <TabsContent value="viaggi" className="mt-3 space-y-3">
          {perms.canViewMezzi && <div className="flex flex-wrap items-start gap-2">
            <LinguetteFiltro label={t("Vista dei viaggi")} scelta={mostraMappaViaggi ? "mappa" : "registro"} onScegli={(v) => cambiaVistaViaggi(v === "mappa")}
              voci={[
                { id: "registro", nome: t("Registro"), icona: <List className="size-4" aria-hidden="true" /> },
                { id: "mappa", nome: t("Storico su mappa"), icona: <Map className="size-4" aria-hidden="true" /> },
              ]} />
            {perms.canViewCosts && <div className="min-w-0 flex-1 basis-72"><Suspense fallback={null}>
              <CarburanteMezzo key={mezzo.id} company={companyId} mezzo={mezzo.id} modifica={puoModificare} />
            </Suspense></div>}
          </div>}
          {mostraMappaViaggi ? <Suspense fallback={<p role="status" className="p-3 text-sm text-muted-foreground">{t("Caricamento storico…")}</p>}>
            <StoricoPercorsiMezzo key={mezzo.id} company={companyId} mezzo={mezzo.id}
              giorno={searchParams.get("giorno") ?? undefined} routing={perms.canViewCalendar && perms.canViewOrders}
              costi={perms.canViewCosts} />
          </Suspense> : <ViaggiMezzoWorkspace key={mezzo.id} companyId={companyId} mezzoId={mezzo.id} readOnly={!puoModificare}
            vedeCosti={perms.canViewCosts} initialDay={searchParams.get("giorno") ?? undefined}
            initialTripId={searchParams.get("viaggio") ?? undefined} />}
        </TabsContent>}
        <TabsContent value="storico" className={cn("mt-3 grid items-start gap-x-4 gap-y-5", !aQuantita && "lg:grid-cols-2")}>
          {!aQuantita && <MezzoStoricoSection mezzoId={mezzo.id} puoModificare={puoModificare} attrezzo={attrezzo} />}
          <section className="min-w-0 space-y-2">
            {!aQuantita && <h3 className="flex min-h-8 items-center text-sm font-semibold">{t("Letture del QR")}</h3>}
            <MezzoScansioniSection mezzoId={mezzo.id} unita={mezzo.unita_misura} />
          </section>
        </TabsContent>
        <TabsContent value="segnalazioni" className="mt-3">
          <MezzoSegnalazioniSection mezzoId={mezzo.id} unita={mezzo.contatore_unita} puoModificare={puoModificare} conKm={!attrezzo || mezzo.contatore != null} />
        </TabsContent>
      </Tabs>

      <MezzoFormDialog open={modificaAperta} onOpenChange={setModificaAperta} mezzo={mezzo} />
      {mezzo.codice && (
        <EtichetteQrDialog
          open={etichetta}
          onOpenChange={setEtichetta}
          voci={[{ id: mezzo.id, codice: mezzo.codice, nome: mezzo.nome, sotto: mezzo.targa ?? categoria }]}
          preselezionati={[mezzo.id]}
          classe={classe}
          companyId={companyId}
          azienda={(effectiveCompany ?? company)?.name ?? ""}
        />
      )}

      <AlertDialog open={confermaElimina} onOpenChange={setConfermaElimina}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare «{nome}»?", { nome: String(mezzo.nome ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Sparisce dall'elenco e non manda più avvisi. Documenti, interventi e storico restano archiviati.")}
              {mezzo.codice ? t(" Il codice {codice} non verrà riusato.", { codice: String(mezzo.codice ?? "") }) : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => elimina.mutate(mezzo.id, { onSuccess: () => navigate(elenco) })}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
