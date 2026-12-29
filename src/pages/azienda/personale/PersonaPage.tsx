/**
 * /azienda/personale/persone/:id — la pagina di una persona (25/12/2026, «mi piace la scheda dell'operaio: la voglio per
 * tutti, con più informazioni»). Stesso disegno di /azienda/manodopera/operai/:id e stessi riquadri; in più contratto,
 * ferie, cedolini, dati personali e collaboratori. «Modifica» apre la scheda di sempre.
 *
 * Quello che si vede dipende da chi guarda, con le regole che c'erano già: cedolini a chi vede la fatturazione, costo a
 * chi vede i costi, squadra e cantieri a chi vede gli operai; dati privati, saldi e assenze a chi può modificare le schede.
 */
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Banknote, Briefcase, CalendarHeart, ChevronLeft, ChevronRight, FileDown, IdCard, Mail, MessageCircle, Pencil, Phone, Smartphone, UserRoundSearch, Users } from "lucide-react";
import { AvatarPersona } from "@/components/hr/AvatarPersona";
import { EliminaPersona } from "@/components/hr/scheda/EliminaPersona";
import { HrProfiloSheet } from "@/components/hr/HrProfiloSheet";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { CaricaDocumentiDialog, CompilaMancantiDialog, compilabiliInsieme } from "@/components/hr/scheda/AzioniPersona";
import { StoriaPersona } from "@/components/hr/scheda/StoriaPersona";
import { DatiMancanti } from "@/components/hr/scheda/DatiMancanti";
import { PresenzePersona, SaldiPersona, TabellaPagamenti } from "@/components/hr/scheda/RiepiloghiPersona";
import { AccessoAppInScheda, useStatiAppOperai } from "@/components/manodopera/AccessoAppOperaio";
import { CalendarioPresenze } from "@/components/manodopera/CalendarioPresenze";
import { assenzeDopoLaFine, eCessato, periodoRapporto } from "@/lib/personale/periodoRapporto";
import { LinkAccessoDialog } from "@/components/manodopera/LinkAccessoDialog";
import { PeriodiOperaio } from "@/components/manodopera/PeriodiOperaio";
import { Cantieri, Documenti, Mezzi, Riquadro, SquadraOperaio, type DocumentoInElenco } from "@/components/manodopera/RiquadriOperaio";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAttesiOggi } from "@/hooks/useAttesiOggi";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useCostiOrariPersone } from "@/hooks/useCostiOrariPersone";
import { useDatiRichiesti } from "@/hooks/useDatiRichiesti";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useHrAssenze, useRichiesteAssenzaPersona } from "@/hooks/useHrAssenze";
import { getHrFileUrl, useHrDocumenti } from "@/hooks/useHrDocumenti";
import { useHrSedi } from "@/hooks/useHrSedi";
import { chiaviOperai, oggiRoma, useSchedaOperaio, type GiornoOperaio } from "@/hooks/useOperai";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { usePermissions } from "@/hooks/usePermissions";
import { useRichieste } from "@/hooks/useRichieste";
import { apriDocumentoDopoAttesa } from "@/lib/campo/apriDocumento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { accessoPiattaforma, ETICHETTA_ACCESSO } from "@/lib/hr/accessoPiattaforma";
import { CONTRATTO_LABELS } from "@/lib/hr/etichetteContratto";
import { unisciAssenze } from "@/lib/personale/assenzeUnite";
import { statoBreve } from "@/lib/personale/attesiOggi";
import { datiMancanti } from "@/lib/personale/datiMancanti";
import { documentiMancanti } from "@/lib/personale/documentiRichiesti";
import { statiDocumenti } from "@/lib/personale/statiDocumenti";
import { cn } from "@/lib/utils";
import type { HrProfilo } from "@/types/hr";
import { categoriaLabel, tipoAssenzaLabel, type HrDocumentoCategoria } from "@/types/hrDocumenti";
import { toast } from "sonner";
import { numeroWhatsAppOperativo } from "../../../../supabase/functions/_shared/telefonoE164";

const NuovaRichiestaDialog = lazy(() => import("@/components/personale/richieste/NuovaRichiestaDialog").then((x) => ({ default: x.NuovaRichiestaDialog })));
const RegistraPresenzaDialog = lazy(() => import("@/components/personale/RegistraPresenzaDialog").then((x) => ({ default: x.RegistraPresenzaDialog })));

const ELENCO = "/azienda/personale?tab=profili";
const paginaDi = (id: string) => `/azienda/personale/persone/${id}`;
const nomeDi = (p: HrProfilo) => `${p.nome ?? ""} ${p.cognome ?? ""}`.trim();
const LINK = "text-xs font-medium text-orange-700 hover:underline";
type Finestra = "compila" | "assenza" | { carica: HrDocumentoCategoria | null } | { giorno: GiornoOperaio } | null;
type Voce = { scheda: string; campo?: string };

export default function PersonaPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const { data: tutti, isLoading, isError, refetch } = useAllHrProfili();
  const persona = tutti?.find((p) => p.id === id);

  if (isLoading) return (
    <div className="space-y-3" aria-busy="true" aria-label={t("Caricamento")}>
      <div className="flex items-center gap-3"><Skeleton className="h-12 w-12 rounded-full" /><Skeleton className="h-8 w-64" /></div>
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-48 w-full rounded-xl" />)}
      </div>
    </div>
  );
  if (isError) return <HrQueryError label={t("Profili non disponibili")} onRetry={() => void refetch()} />;
  if (!persona) return (
    <div role="alert" className="mx-auto max-w-md space-y-3 rounded-xl border bg-white px-6 py-10 text-center">
      <UserRoundSearch className="mx-auto h-7 w-7 text-orange-600" aria-hidden="true" />
      <p className="font-semibold text-slate-900">{t("Questa persona non c'è o non puoi vederla.")}</p>
      <Button asChild variant="outline" size="sm"><Link to={ELENCO}>{t("Torna alle persone")}</Link></Button>
    </div>
  );
  // Una persona alla volta: passando al responsabile non restano aperte finestre o mesi di quella prima.
  return <Pagina key={persona.id} p={persona} tutti={tutti ?? []} />;
}

function Pagina({ p, tutti }: { p: HrProfilo; tutti: HrProfilo[] }) {
  const t = useT();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const { daElenco = false, fila: filaElenco } = (useLocation().state ?? {}) as { daElenco?: boolean; fila?: string[] };
  const permessi = usePermissions();
  const companyId = useEffectiveCompanyId();
  const pronti = !permessi.isLoading;
  const puoModificare = pronti && !permessi.solaLettura && !!(permessi.isAdmin || permessi.canEditPersone);
  const vedePaghe = pronti && !!(permessi.isAdmin || permessi.canViewBilling);
  const vedeMezzi = pronti && (!!permessi.isAdmin || permessi.canViewMezzi === true);
  const vedeOperai = pronti && permessi.canViewOperai === true;
  const vedeCommesse = pronti && (!!permessi.isAdmin || permessi.canViewOrders === true);

  const oggi = useAttesiOggi().persone.find((x) => x.id === p.id);
  const { richiesti } = useDatiRichiesti(companyId);
  const { data: utenti } = useCompanyStaffUsers(companyId);
  const accessoApp = useStatiAppOperai().data?.[p.id];
  const accesso = p.lavora_in_cantiere ? null : accessoPiattaforma(p, utenti);
  const cantiere = useSchedaOperaio(vedeOperai ? p.id : undefined);
  const s = cantiere.data;

  const [voce, setVoce] = useState<Voce | null>(null);
  const [finestra, setFinestra] = useState<Finestra>(null);
  const chiudi = () => setFinestra(null);
  const qc = useQueryClient();
  const richieste = useRichieste().data;
  const { data: documenti } = useHrDocumenti(puoModificare ? p.id : null);
  const { data: sedi } = useHrSedi();
  const senza = puoModificare ? documentiMancanti(p, documenti && new Set(documenti.map((d) => d.categoria)), richiesti) : [];
  const [stampa, setStampa] = useState(false);
  const scaricaScheda = async () => {
    if (stampa || !documenti) return;
    setStampa(true);
    try {
      const { scaricaSchedaPersona } = await import("@/lib/personale/scaricaSchedaPersona");
      await scaricaSchedaPersona(p, documenti, sedi?.find((x) => x.id === p.sede_id)?.nome, senza.map((d) => d.etichetta));
    } catch { toast.error(t("Scheda non creata. Riprova.")); } finally { setStampa(false); }
  };
  const [linkAperto, setLinkAperto] = useState(false);
  const mancanti = puoModificare ? datiMancanti(p, richiesti) : [];
  const numero = p.telefono || (puoModificare ? p.telefono_privato : null);
  const wa = numeroWhatsAppOperativo(numero);
  const insieme = compilabiliInsieme(mancanti);
  // Dall'elenco si scorre quello che c'era, con i suoi filtri; aprendo il link diretto, tutti in ordine di cognome.
  const fila = useMemo(() => filaElenco?.includes(p.id) ? filaElenco.flatMap((x) => tutti.filter((y) => y.id === x)) : tutti.filter((x) => x.attivo || x.id === p.id).sort((a, b) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`, "it")), [tutti, p.id, filaElenco]);
  const posto = fila.findIndex((x) => x.id === p.id);
  const vaiA = (altro: HrProfilo) => navigate(paginaDi(altro.id), { replace: true, state: { daElenco, fila: filaElenco } });
  const indietro = () => (daElenco ? navigate(-1) : navigate(ELENCO));

  const chiE = <>
    {p.mansione && <span className="font-medium text-slate-700">{p.mansione}</span>}
    {p.reparto && <span>{p.mansione && "· "}{p.reparto}</span>}
    {oggi && <Badge variant="outline" className={cn("font-medium", oggi.gruppo === "manca" ? "border-orange-200 bg-orange-50 text-orange-700" : oggi.gruppo === "in_azienda" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600")}>
      {t("Oggi")}: {t(statoBreve(oggi))}{oggi.ora && oggi.gruppo !== "non_timbra" ? ` ${oggi.ora}` : ""}
    </Badge>}
    {!p.attivo && <Badge variant="outline" className="border-slate-300 text-slate-600">{t("Cessato")}</Badge>}
    {p.lavora_in_cantiere ? <AccessoAppInScheda profiloId={p.id} /> : accesso && (
      <Badge variant="outline" className={accesso.stato === "entra" ? "text-emerald-700" : "text-muted-foreground"}>{t(ETICHETTA_ACCESSO[accesso.stato])}</Badge>
    )}
  </>;
  const contatti = (numero || p.email) && (
    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {numero && <a href={`tel:${numero.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 text-slate-700 hover:text-orange-700">
        <Phone className="h-4 w-4 text-slate-400" aria-hidden="true" />{numero}</a>}
      {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-slate-700 hover:text-orange-700">
        <MessageCircle className="h-4 w-4 text-slate-400" aria-hidden="true" />WhatsApp</a>}
      {p.email && <a href={`mailto:${p.email}`} className="inline-flex min-w-0 items-center gap-1.5 text-slate-700 hover:text-orange-700">
        <Mail className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span className="truncate">{p.email}</span></a>}
    </div>
  );
  const daiApp = puoModificare && permessi.isAdmin && accessoApp?.stato === "mai_dato" && p.employee_id && (
    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setLinkAperto(true)}><Smartphone className="h-4 w-4" aria-hidden="true" />{t("Dagli l'app")}</Button>
  );

  const elimina = puoModificare && permessi.isAdmin && p.attivo && p.company_id === companyId && (
    <EliminaPersona persona={p} onSuccess={indietro} />
  );
  const schedaPdf = puoModificare && <Button size="sm" variant="outline" className="gap-1.5" disabled={stampa || !documenti} onClick={() => void scaricaScheda()}><FileDown className="h-4 w-4" aria-hidden="true" />{stampa ? t("Preparazione…") : t("Scheda PDF")}</Button>;

  return (
    <div className="space-y-3">
      {telefono ? (
        <TestataScheda titolo={nomeDi(p)} indietro={{ etichetta: t("Persone"), onClick: indietro }} azioni={daiApp || schedaPdf ? <>{daiApp}{schedaPdf}{elimina}</> : undefined} sotto={<>{chiE}{contatti}</>}
          nuovo={puoModificare ? { etichetta: t("Modifica"), icona: Pencil, onClick: () => setVoce({ scheda: "anagrafica" }) } : undefined} />
      ) : <>
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={indietro} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("Persone")}
          </button>
          {fila.length > 1 && <div className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={posto <= 0} aria-label={t("Persona precedente")} title={posto > 0 ? nomeDi(fila[posto - 1]) : undefined} onClick={() => vaiA(fila[posto - 1])}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
            {t("{n} di {tot}", { n: String(posto + 1), tot: String(fila.length) })}
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={posto >= fila.length - 1} aria-label={t("Persona successiva")} title={posto < fila.length - 1 ? nomeDi(fila[posto + 1]) : undefined} onClick={() => vaiA(fila[posto + 1])}><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
          </div>}
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AvatarPersona nome={p.nome} cognome={p.cognome} colore={p.colore_avatar} foto={p.foto_url} className="h-14 w-14 text-lg" />
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold tracking-tight text-foreground">{nomeDi(p)}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">{chiE}</div>
              {contatti}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {daiApp}
            {schedaPdf}
            {elimina}
            {puoModificare && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setVoce({ scheda: "anagrafica" })}><Pencil className="h-4 w-4" aria-hidden="true" />{t("Modifica")}</Button>}
          </div>
        </div>
      </>}

      {mancanti.length > 0 && <div className="overflow-hidden rounded-xl border border-orange-200 [&>div]:border-b-0"><DatiMancanti mancanti={mancanti} onVai={(scheda, campo) => setVoce({ scheda, campo })} onTutti={insieme.length ? () => setFinestra("compila") : undefined} /></div>}
      {puoModificare && <DaSistemare p={p} mezzi={vedeMezzi ? s?.mezzi : undefined} senza={senza} onCarica={(carica) => setFinestra({ carica })} onDocumenti={() => setVoce({ scheda: "documenti" })} onContratto={() => setVoce({ scheda: "contratto" })} />}
      {s && <SquadraOperaio s={s} modificabile={s.puo_modificare && !permessi.solaLettura && !!p.attivo && !!p.lavora_in_cantiere} />}

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          {vedeOperai ? <CalendarioPresenze profiloId={p.id} rapporto={periodoRapporto(p)} onCorreggi={puoModificare ? (giorno) => setFinestra({ giorno }) : undefined} />
            : <div className="rounded-xl border bg-white p-3 shadow-sm"><PresenzePersona persona={p} /></div>}
          {puoModificare && <FerieAssenze p={p} onApri={() => setVoce({ scheda: "assenze" })} onNuova={p.attivo ? () => setFinestra("assenza") : undefined} />}
          {vedePaghe && <Riquadro titolo={t("Cedolini e pagamenti")} icona={Banknote}
            destra={puoModificare && <button type="button" className={LINK} onClick={() => setVoce({ scheda: "pagamenti" })}>{t("Vedi tutti")}</button>}>
            <TabellaPagamenti persona={p} massimo={6} />
          </Riquadro>}
        </div>
        <div className="min-w-0 space-y-3">
          <Contratto p={p} completo={puoModificare} onApri={puoModificare ? () => setVoce({ scheda: "contratto" }) : undefined} />
          {vedeOperai && p.lavora_in_cantiere && (cantiere.isError
            ? <HrQueryError label={t("Cantieri non disponibili")} onRetry={() => void cantiere.refetch()} />
            : s ? <Cantieri cantieri={s.cantieri} linkCommesse={vedeCommesse}>
              {p.employee_id && <PeriodiOperaio companyId={p.company_id} employeeId={p.employee_id} linkCommesse={vedeCommesse}
                modificabile={s.puo_modificare && !permessi.solaLettura && !!p.attivo} />}
            </Cantieri> : <Skeleton className="h-32 w-full rounded-xl" />)}
          <DocumentiPersona p={p} onCarica={puoModificare ? () => setFinestra({ carica: null }) : undefined} onApri={puoModificare ? () => setVoce({ scheda: "documenti" }) : undefined} />
          {s && vedeMezzi && (s.mezzi.length > 0 || p.lavora_in_cantiere) && <Mezzi mezzi={s.mezzi} linkMezzi />}
          {puoModificare && <DatiPersonali p={p} onApri={() => setVoce({ scheda: "anagrafica" })} />}
          <Collaboratori p={p} tutti={tutti} />
          {puoModificare && <StoriaPersona p={p} cantieri={s?.cantieri} squadra={s?.squadra?.nome} vede={{ costi: permessi.canViewCosts === true, dpi: vedeOperai || permessi.canViewSicurezzaCantiere === true, squadra: vedeOperai }} />}
        </div>
      </div>

      {puoModificare && <HrProfiloSheet open={!!voce} onOpenChange={(aperto) => { if (!aperto) setVoce(null); }} profilo={p} allProfili={tutti}
        apriSu={voce} oggi={oggi} onApriProfilo={(altro) => navigate(paginaDi(altro.id))} />}
      {finestra === "compila" && <CompilaMancantiDialog p={p} tutti={tutti} mancanti={mancanti} onClose={chiudi} />}
      {finestra && typeof finestra === "object" && "carica" in finestra && <CaricaDocumentiDialog p={p} proposta={finestra.carica ?? undefined} onClose={chiudi} />}
      <Suspense fallback={null}>
        {finestra === "assenza" && <NuovaRichiestaDialog profili={tutti} richieste={richieste ?? []} puoApprovare={!!permessi.isAdmin} personaIniziale={p.id} onClose={chiudi}
          onCreata={() => void qc.invalidateQueries({ queryKey: chiaviOperai.tutti })} />}
        {finestra && typeof finestra === "object" && "giorno" in finestra && <RegistraPresenzaDialog dataIniziale={finestra.giorno.data} orari={{ entrata: finestra.giorno.prima_entrata, uscita: finestra.giorno.uscita_mancante ? null : finestra.giorno.ultima_uscita }} oggi={oggiRoma()} personaIniziale={p.id} onClose={chiudi}
          onSaved={() => { void qc.invalidateQueries({ queryKey: chiaviOperai.tutti }); chiudi(); }} />}
      </Suspense>
      {daiApp && <LinkAccessoDialog aperto={linkAperto} onAperto={setLinkAperto} employeeIds={[p.employee_id!]} />}
    </div>
  );
}

/** Etichetta e valore su una riga. Una voce senza valore non occupa spazio: ciò che serve e manca sta nell'avviso in alto. */
function Voci({ voci }: { voci: [string, ReactNode][] }) {
  const piene = voci.filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false);
  if (!piene.length) return <Vuoto />;
  return <dl className="divide-y text-sm">{piene.map(([nome, valore]) => (
    <div key={nome} className="flex items-baseline justify-between gap-4 py-1.5"><dt className="shrink-0 text-muted-foreground">{nome}</dt><dd className="min-w-0 break-words text-right font-medium text-slate-900">{valore}</dd></div>
  ))}</dl>;
}
function Vuoto() {
  const t = useT();
  return <p className="text-sm text-muted-foreground">{t("Ancora niente di scritto.")}</p>;
}
function Apri({ onApri, altro }: { onApri?: () => void; altro?: { nome: string; onClick: () => void } }) {
  const t = useT();
  if (!onApri && !altro) return null;
  return <span className="flex items-center gap-4">
    {altro && <button type="button" className={LINK} onClick={altro.onClick}>{altro.nome}</button>}
    {onApri && <button type="button" className={LINK} onClick={onApri}>{t("Apri")}</button>}
  </span>;
}

function Contratto({ p, completo, onApri }: { p: HrProfilo; completo: boolean; onApri?: () => void }) {
  const t = useT();
  const { data: sedi } = useHrSedi();
  const { data: costi } = useCostiOrariPersone();
  const costo = costi?.get(p.id);
  const ora = (v: string | null) => v?.slice(0, 5);
  return (
    <Riquadro titolo={t("Contratto e orario")} icona={Briefcase} destra={<Apri onApri={onApri} />}>
      <Voci voci={[
        [t("Contratto"), t(CONTRATTO_LABELS[p.tipo_contratto] || p.tipo_contratto || "")],
        [t("Data Assunzione"), p.data_assunzione && formatDateIt(p.data_assunzione)],
        [t("Data Cessazione"), p.data_cessazione && formatDateIt(p.data_cessazione)],
        ...(completo ? [
          [t("Orario"), p.orario_inizio && p.orario_fine && `${ora(p.orario_inizio)}–${ora(p.orario_fine)}`],
          [t("Ore settimanali"), p.ore_settimanali > 0 && t("{ore} ore", { ore: String(p.ore_settimanali) })],
          [t("Livello"), p.livello_ccnl],
          [t("Sede"), sedi?.find((x) => x.id === p.sede_id)?.nome],
        ] as [string, ReactNode][] : []),
        [t("Matricola"), p.matricola],
        [t("Costo orario"), costo ? formatCurrency(costo) : null],
      ]} />
    </Riquadro>
  );
}

const TONO_RICHIESTA: Record<string, { nome: string; classe: string }> = {
  in_attesa: { nome: "In attesa", classe: "text-orange-700" }, approvata: { nome: "Approvata", classe: "text-emerald-700" },
  rifiutata: { nome: "Rifiutata", classe: "text-red-700" }, annullata: { nome: "Annullata", classe: "text-muted-foreground" }, revocata: { nome: "Revocata", classe: "text-muted-foreground" },
};
const NOMI_RICHIESTA: Record<string, string> = { ferie: "Ferie", rol: "ROL", lutto: "Lutto", legge_104: "Legge 104", sciopero: "Sciopero", congedo_studio: "Congedo studio" };

/** Ciò che scade o aspetta una decisione, accanto ai dati che mancano: un clic e si è dove si sistema. */
function DaSistemare({ p, mezzi, senza, onCarica, onDocumenti, onContratto }: { p: HrProfilo; mezzi?: { id: string; nome: string }[]; senza: ReturnType<typeof documentiMancanti>; onCarica: (tipo: HrDocumentoCategoria) => void; onDocumenti: () => void; onContratto: () => void }) {
  const t = useT();
  const { data: documenti } = useHrDocumenti(p.id);
  const { data: richieste } = useRichiesteAssenzaPersona(p.company_id, p.id, p.user_id);
  const voce = "rounded underline underline-offset-2 hover:no-underline";
  const riquadro = "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-orange-200 bg-orange-50 px-6 py-2 text-xs text-orange-900 max-sm:px-4";
  // Chi se ne è andato non ha più documenti da rinnovare, ma può avere cose da ridare e ferie da togliere.
  if (eCessato(p, oggiRoma())) {
    const dopo = assenzeDopoLaFine(richieste ?? [], p.data_cessazione);
    if (!mezzi?.length && !dopo.length) return null;
    return (
      <div className={riquadro}>
        <span className="font-medium">{t("Da sistemare")}:</span>
        {(mezzi ?? []).map((m) => <Link key={m.id} className={voce} to={`/azienda/mezzi/${m.id}`}>{t("Deve ridare: {nome}", { nome: m.nome })}</Link>)}
        {dopo.map((r) => <Link key={r.id} className={voce} to={linkRichiesta(r.id)}>{t("{nome} dopo la fine del rapporto: dal {data}", { nome: t(NOMI_RICHIESTA[r.tipo] ?? tipoAssenzaLabel(r.tipo)), data: formatDateIt(r.data_inizio!) })}</Link>)}
      </div>
    );
  }
  const oggi = oggiRoma(), traDueMesi = new Date(Date.parse(oggi) + 60 * 86_400_000).toISOString().slice(0, 10);
  const stati = statiDocumenti(documenti ?? []);
  const scadenze = (documenti ?? []).map((d) => ({ d, stato: stati.get(d.id)!.stato })).filter((x) => x.stato === "scaduto" || x.stato === "in_scadenza");
  const inAttesa = (richieste ?? []).filter((r) => r.stato === "in_attesa");
  const finisce = p.data_cessazione && p.data_cessazione >= oggi && p.data_cessazione <= traDueMesi ? p.data_cessazione : null;
  if (!senza.length && !scadenze.length && !inAttesa.length && !finisce) return null;
  return (
    <div className={riquadro}>
      <span className="font-medium">{t("Da sistemare")}:</span>
      {senza.map((d) => <button key={d.chiave} type="button" className={voce} onClick={() => onCarica(d.categorie[0])}>{t("Carica: {nome}", { nome: t(d.etichetta) })}</button>)}
      {scadenze.map(({ d, stato }) => <button key={d.id} type="button" className={cn(voce, stato === "scaduto" && "font-medium text-red-700")} onClick={onDocumenti}>
        {t(stato === "scaduto" ? "{nome}: da rinnovare dal {data}" : "{nome} scade il {data}", { nome: d.titolo || t(categoriaLabel(d.categoria)), data: formatDateIt(d.data_scadenza!) })}</button>)}
      {finisce && <button type="button" className={voce} onClick={onContratto}>{t("{nome} scade il {data}", { nome: t("Contratto"), data: formatDateIt(finisce) })}</button>}
      {inAttesa.map((r) => <Link key={r.id} className={voce} to={linkRichiesta(r.id)}>{t("{nome} da approvare", { nome: t(NOMI_RICHIESTA[r.tipo] ?? tipoAssenzaLabel(r.tipo)) })}</Link>)}
    </div>
  );
}
const linkRichiesta = (id: string) => `/azienda/personale?tab=richieste&hr_richiesta=${id}`;

function FerieAssenze({ p, onApri, onNuova }: { p: HrProfilo; onApri: () => void; onNuova?: () => void }) {
  const t = useT();
  const eventi = useHrAssenze(p.id), richieste = useRichiesteAssenzaPersona(p.company_id, p.id, p.user_id);
  const voci = unisciAssenze(eventi.data ?? [], richieste.data ?? []).slice(0, 5);
  const errore = eventi.isError || richieste.isError;
  return (
    <Riquadro titolo={t("Ferie e assenze")} icona={CalendarHeart} destra={<Apri onApri={onApri} altro={onNuova && { nome: t("Nuova assenza"), onClick: onNuova }} />}>
      <SaldiPersona persona={p} />
      {errore ? <HrQueryError label={t("Assenze non disponibili")} onRetry={() => { void eventi.refetch(); void richieste.refetch(); }} />
        : eventi.isLoading || richieste.isLoading ? <Skeleton className="mt-2 h-16 w-full rounded-lg" />
        : !voci.length ? <p className="mt-2 text-sm text-muted-foreground">{t("Nessuna assenza registrata.")}</p> : (
          <ul className="mt-1 divide-y">{voci.map((v) => {
            const d = v.origine === "evento" ? v.evento : v.richiesta;
            const stato = v.origine === "richiesta" ? TONO_RICHIESTA[v.richiesta.stato] : null;
            return (
              <li key={v.chiave} className="flex items-center justify-between gap-3 py-2 text-sm">
                {v.origine === "richiesta"
                  ? <Link to={linkRichiesta(v.richiesta.id)} className="min-w-0 truncate font-medium text-slate-900 underline-offset-2 hover:text-orange-700 hover:underline">{t(NOMI_RICHIESTA[d.tipo] ?? tipoAssenzaLabel(d.tipo))}</Link>
                  : <span className="min-w-0 truncate font-medium text-slate-900">{t(NOMI_RICHIESTA[d.tipo] ?? tipoAssenzaLabel(d.tipo))}</span>}
                <span className="shrink-0 text-xs tabular-nums text-slate-500">
                  {formatDateIt(d.data_inizio)}{d.data_fine && d.data_fine !== d.data_inizio && ` – ${formatDateIt(d.data_fine)}`}
                  {stato && <span className={cn("ml-2 font-medium", stato.classe)}>{t(stato.nome)}</span>}
                </span>
              </li>
            );
          })}</ul>
        )}
    </Riquadro>
  );
}

function DocumentiPersona({ p, onApri, onCarica }: { p: HrProfilo; onApri?: () => void; onCarica?: () => void }) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useHrDocumenti(p.id);
  const elenco = useMemo(() => {
    const stati = statiDocumenti(data ?? []);
    // Chi ha già il suo rinnovo non è più da guardare: resta nella scheda.
    return (data ?? []).flatMap((d): DocumentoInElenco[] => {
      const stato = stati.get(d.id)!.stato;
      return stato === "sostituito" ? [] : [{ id: d.id, categoria: d.categoria, titolo: d.titolo ?? "", ente: d.ente ?? null, data_scadenza: d.data_scadenza, stato, conFile: !!d.file_path }];
    });
  }, [data]);
  // Il file, come nella scheda, si apre solo a chi può modificare il Personale: a chi guarda restano titolo e scadenza.
  const apriFile = async (id: string) => {
    const d = data?.find((x) => x.id === id);
    if (d?.file_path && !await apriDocumentoDopoAttesa(() => getHrFileUrl(d.file_path!), d.file_name ?? undefined)) toast.error(t("File non disponibile. Riprova."));
  };
  if (isError) return <HrQueryError label={t("Documenti non disponibili")} onRetry={() => void refetch()} />;
  if (isLoading) return <Skeleton className="h-32 w-full rounded-xl" />;
  return <Documenti documenti={elenco} vuoto={t("Nessun documento. Carica contratto, visita medica, corsi sicurezza…")} onApriFile={onCarica ? (id) => void apriFile(id) : undefined} destra={<Apri onApri={onApri} altro={onCarica && { nome: t("Carica"), onClick: onCarica }} />} />;
}

function DatiPersonali({ p, onApri }: { p: HrProfilo; onApri: () => void }) {
  const t = useT();
  const iban = p.iban?.replace(/\s/g, "");
  const emergenza = [p.contatto_emergenza_nome, p.contatto_emergenza_telefono].filter(Boolean).join(" · ");
  return (
    <Riquadro titolo={t("Dati personali")} icona={IdCard} destra={<Apri onApri={onApri} />}>
      <Voci voci={[
        [t("Data di nascita"), p.data_nascita && [formatDateIt(p.data_nascita), p.luogo_nascita].filter(Boolean).join(" · ")],
        [t("Codice Fiscale"), p.codice_fiscale],
        [t("Residenza"), [p.indirizzo, [p.cap_residenza, p.citta_residenza].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
        [t("Email privata"), p.email_privata],
        [t("Contatto di emergenza"), emergenza],
        // Intero solo nella scheda: qui basta riconoscerlo.
        [t("IBAN per lo stipendio"), iban && `•••• ${iban.slice(-4)}`],
        [t("Note interne"), p.note_interne && <span className="whitespace-pre-line">{p.note_interne}</span>],
      ]} />
    </Riquadro>
  );
}

function Collaboratori({ p, tutti }: { p: HrProfilo; tutti: HrProfilo[] }) {
  const t = useT();
  const responsabile = tutti.find((x) => x.id === p.responsabile_id);
  const sotto = tutti.filter((x) => x.responsabile_id === p.id && x.attivo);
  if (!responsabile && !sotto.length) return null;
  const riga = (x: HrProfilo, nota: string | null) => (
    <li key={x.id}><Link to={paginaDi(x.id)} className="group flex items-center gap-2.5 py-1.5 text-sm">
      <AvatarPersona nome={x.nome} cognome={x.cognome} colore={x.colore_avatar} foto={x.foto_url} className="h-7 w-7 text-[10px]" />
      <span className="min-w-0 truncate font-medium text-slate-900 group-hover:text-orange-700 group-hover:underline">{nomeDi(x)}</span>
      {nota && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{nota}</span>}
    </Link></li>
  );
  return (
    <Riquadro titolo={t("Con chi lavora")} icona={Users}>
      <ul className="divide-y">{responsabile && riga(responsabile, t("Responsabile"))}{sotto.map((x) => riga(x, x.mansione))}</ul>
    </Riquadro>
  );
}
