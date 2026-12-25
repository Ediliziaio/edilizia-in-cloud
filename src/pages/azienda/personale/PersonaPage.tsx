/**
 * /azienda/personale/persone/:id — la pagina di una persona (25/12/2026, «mi piace la scheda dell'operaio: la voglio per
 * tutti, con più informazioni»). Stesso disegno di /azienda/manodopera/operai/:id e stessi riquadri; in più contratto,
 * ferie, cedolini, dati personali e collaboratori. «Modifica» apre la scheda di sempre.
 *
 * Quello che si vede dipende da chi guarda, con le regole che c'erano già: cedolini a chi vede la fatturazione, costo a
 * chi vede i costi, squadra e cantieri a chi vede gli operai; dati privati, saldi e assenze a chi può modificare le schede.
 */
import { useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Banknote, Briefcase, CalendarHeart, IdCard, Mail, Pencil, Phone, Smartphone, UserRoundSearch, Users } from "lucide-react";
import { AvatarPersona } from "@/components/hr/AvatarPersona";
import { HrProfiloSheet } from "@/components/hr/HrProfiloSheet";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { DatiMancanti } from "@/components/hr/scheda/DatiMancanti";
import { PresenzePersona, SaldiPersona, TabellaPagamenti } from "@/components/hr/scheda/RiepiloghiPersona";
import { AccessoAppInScheda, useStatiAppOperai } from "@/components/manodopera/AccessoAppOperaio";
import { CalendarioPresenze } from "@/components/manodopera/CalendarioPresenze";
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
import { useHrDocumenti } from "@/hooks/useHrDocumenti";
import { useHrSedi } from "@/hooks/useHrSedi";
import { useSchedaOperaio } from "@/hooks/useOperai";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { accessoPiattaforma, ETICHETTA_ACCESSO } from "@/lib/hr/accessoPiattaforma";
import { CONTRATTO_LABELS } from "@/lib/hr/etichetteContratto";
import { unisciAssenze } from "@/lib/personale/assenzeUnite";
import { statoBreve } from "@/lib/personale/attesiOggi";
import { datiMancanti } from "@/lib/personale/datiMancanti";
import { statiDocumenti } from "@/lib/personale/statiDocumenti";
import { cn } from "@/lib/utils";
import type { HrProfilo } from "@/types/hr";
import { tipoAssenzaLabel } from "@/types/hrDocumenti";

const ELENCO = "/azienda/personale?tab=profili";
const paginaDi = (id: string) => `/azienda/personale/persone/${id}`;
const nomeDi = (p: HrProfilo) => `${p.nome ?? ""} ${p.cognome ?? ""}`.trim();
const LINK = "text-xs font-medium text-orange-700 hover:underline";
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
  const daElenco = !!(useLocation().state as { daElenco?: boolean } | null)?.daElenco;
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
  const [linkAperto, setLinkAperto] = useState(false);
  const mancanti = puoModificare ? datiMancanti(p, richiesti) : [];
  const numero = p.telefono || (puoModificare ? p.telefono_privato : null);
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
      {p.email && <a href={`mailto:${p.email}`} className="inline-flex min-w-0 items-center gap-1.5 text-slate-700 hover:text-orange-700">
        <Mail className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span className="truncate">{p.email}</span></a>}
    </div>
  );
  const daiApp = puoModificare && permessi.isAdmin && accessoApp?.stato === "mai_dato" && p.employee_id && (
    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setLinkAperto(true)}><Smartphone className="h-4 w-4" aria-hidden="true" />{t("Dagli l'app")}</Button>
  );

  return (
    <div className="space-y-3">
      {telefono ? (
        <TestataScheda titolo={nomeDi(p)} indietro={{ etichetta: t("Persone"), onClick: indietro }} azioni={daiApp || undefined} sotto={<>{chiE}{contatti}</>}
          nuovo={puoModificare ? { etichetta: t("Modifica"), icona: Pencil, onClick: () => setVoce({ scheda: "anagrafica" }) } : undefined} />
      ) : <>
        <button type="button" onClick={indietro} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("Persone")}
        </button>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AvatarPersona nome={p.nome} cognome={p.cognome} colore={p.colore_avatar} foto={p.foto_url} className="h-14 w-14 text-lg" />
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold tracking-tight text-foreground">{nomeDi(p)}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">{chiE}</div>
              {contatti}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {daiApp}
            {puoModificare && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setVoce({ scheda: "anagrafica" })}><Pencil className="h-4 w-4" aria-hidden="true" />{t("Modifica")}</Button>}
          </div>
        </div>
      </>}

      {mancanti.length > 0 && <div className="overflow-hidden rounded-xl border border-orange-200 [&>div]:border-b-0"><DatiMancanti mancanti={mancanti} onVai={(scheda, campo) => setVoce({ scheda, campo })} /></div>}
      {s && <SquadraOperaio s={s} modificabile={s.puo_modificare && !permessi.solaLettura && !!p.attivo && !!p.lavora_in_cantiere} />}

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          {vedeOperai ? <CalendarioPresenze profiloId={p.id} />
            : <div className="rounded-xl border bg-white p-3 shadow-sm"><PresenzePersona persona={p} /></div>}
          {puoModificare && <FerieAssenze p={p} onApri={() => setVoce({ scheda: "assenze" })} />}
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
          <DocumentiPersona p={p} onApri={puoModificare ? () => setVoce({ scheda: "documenti" }) : undefined} />
          {s && vedeMezzi && (s.mezzi.length > 0 || p.lavora_in_cantiere) && <Mezzi mezzi={s.mezzi} linkMezzi />}
          {puoModificare && <DatiPersonali p={p} onApri={() => setVoce({ scheda: "anagrafica" })} />}
          <Collaboratori p={p} tutti={tutti} />
        </div>
      </div>

      {puoModificare && <HrProfiloSheet open={!!voce} onOpenChange={(aperto) => { if (!aperto) setVoce(null); }} profilo={p} allProfili={tutti}
        apriSu={voce} oggi={oggi} onApriProfilo={(altro) => navigate(paginaDi(altro.id))} />}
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
function Apri({ onApri }: { onApri?: () => void }) {
  const t = useT();
  return onApri ? <button type="button" className={LINK} onClick={onApri}>{t("Apri")}</button> : null;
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

function FerieAssenze({ p, onApri }: { p: HrProfilo; onApri: () => void }) {
  const t = useT();
  const eventi = useHrAssenze(p.id), richieste = useRichiesteAssenzaPersona(p.company_id, p.id, p.user_id);
  const voci = unisciAssenze(eventi.data ?? [], richieste.data ?? []).slice(0, 5);
  const errore = eventi.isError || richieste.isError;
  return (
    <Riquadro titolo={t("Ferie e assenze")} icona={CalendarHeart} destra={<Apri onApri={onApri} />}>
      <SaldiPersona persona={p} />
      {errore ? <HrQueryError label={t("Assenze non disponibili")} onRetry={() => { void eventi.refetch(); void richieste.refetch(); }} />
        : eventi.isLoading || richieste.isLoading ? <Skeleton className="mt-2 h-16 w-full rounded-lg" />
        : !voci.length ? <p className="mt-2 text-sm text-muted-foreground">{t("Nessuna assenza registrata.")}</p> : (
          <ul className="mt-1 divide-y">{voci.map((v) => {
            const d = v.origine === "evento" ? v.evento : v.richiesta;
            const stato = v.origine === "richiesta" ? TONO_RICHIESTA[v.richiesta.stato] : null;
            return (
              <li key={v.chiave} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate font-medium text-slate-900">{t(NOMI_RICHIESTA[d.tipo] ?? tipoAssenzaLabel(d.tipo))}</span>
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

function DocumentiPersona({ p, onApri }: { p: HrProfilo; onApri?: () => void }) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useHrDocumenti(p.id);
  const elenco = useMemo(() => {
    const stati = statiDocumenti(data ?? []);
    // Chi ha già il suo rinnovo non è più da guardare: resta nella scheda.
    return (data ?? []).flatMap((d): DocumentoInElenco[] => {
      const stato = stati.get(d.id)!.stato;
      return stato === "sostituito" ? [] : [{ id: d.id, categoria: d.categoria, titolo: d.titolo ?? "", ente: d.ente ?? null, data_scadenza: d.data_scadenza, stato }];
    });
  }, [data]);
  if (isError) return <HrQueryError label={t("Documenti non disponibili")} onRetry={() => void refetch()} />;
  if (isLoading) return <Skeleton className="h-32 w-full rounded-xl" />;
  return <Documenti documenti={elenco} vuoto={t("Nessun documento. Carica contratto, visita medica, corsi sicurezza…")} destra={<Apri onApri={onApri} />} />;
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
