import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Ban, Building2, Calculator, KeyRound, MoreHorizontal, Pencil, Play, Users, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AccessControlDialog } from "@/components/admin/AccessControlDialog";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { CommercialistiAnalytics } from "@/components/admin/commercialisti/CommercialistiAnalytics";
import { ElencoTabella, type ColonnaElenco } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { DettaglioRiga, SCHEDA_ELENCO } from "@/components/admin/DettaglioRiga";
import { EditEntityDialog } from "@/components/admin/EditEntityDialog";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { LastAccessBadge } from "@/components/admin/LastAccessBadge";
import type { TonoNumero } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { latestActivity, useAdminActivity, type ActivityEntry } from "@/hooks/useAdminActivity";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { ACCESS_MODE_OPTIONS } from "@/lib/commercialista/livelliAccesso";
import { companyStatusLabelIt } from "@/lib/companyStatusLabel";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";

const STUDIO_LABEL: Record<string, string> = {
  active: "Attivo", pending_contract: "Contratto in attesa", suspended: "Sospeso", archived: "Archiviato",
};
const DOCUMENTO_LABEL: Record<string, string> = {
  pending: "In attesa", sent: "Inviato", signed: "Firmato", approved: "Approvato",
  rejected: "Rifiutato", not_required: "Non richiesto",
};
const DELEGA_LABEL: Record<string, string> = {
  active: "Attiva", invited: "Invito in attesa", suspended: "Sospesa",
};
const MEMBRO_LABEL: Record<string, string> = { active: "Attivo", invited: "Invitato", suspended: "Sospeso" };
const RUOLO_LABEL: Record<string, string> = {
  owner: "Titolare", admin: "Amministratore", collaborator: "Collaboratore", viewer: "Solo lettura",
};
const TONO_STATO: Record<string, TonoNumero> = { active: "buono", invited: "attenzione", pending_contract: "attenzione", suspended: "critico", archived: "spento" };
const MODALITA_LABEL = new Map<string, string>(ACCESS_MODE_OPTIONS.map(m => [m.value, m.label]));
const FILTRI_STUDIO = [["active", "Attivi"], ["pending_contract", "Contratto in attesa"], ["suspended", "Sospesi"], ["archived", "Archiviati"]];
const FILTRI_DELEGA = [["active", "Attive"], ["invited", "Inviti in attesa"], ["suspended", "Sospese"], ["none", "Senza deleghe"]];
const ORDINI = [["recenti", "Più recenti"], ["nome", "Nome A–Z"], ["deleghe", "Più deleghe attive"]];
const DATA_IT = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });
const GIORNO_MS = 86_400_000;
const CHIAVE_STUDI = ["admin-commercialisti"] as const;

type Membro = {
  user_id: string; name: string | null; email: string | null; role: string; status: string;
};
type Delega = {
  id: string; company_id: string; status: string; access_mode: string;
  company_name: string | null; company_status: string | null;
};

async function fetchStudi() {
  const { data: firms, error } = await supabase
    .from("accountant_firms")
    .select("id, name, status, owner_user_id, email, vat_number, fiscal_code, contract_status, dpa_status, created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;
  if (!firms?.length) return [];

  const firmIds = firms.map(firm => firm.id);
  const [membri, deleghe] = await Promise.all([
    supabase.from("accountant_firm_members").select("firm_id, user_id, role, status").in("firm_id", firmIds),
    supabase.from("accountant_company_access")
      .select("id, firm_id, company_id, status, access_mode, company:companies!inner(name, status)")
      .in("firm_id", firmIds).in("status", ["active", "invited", "suspended"]),
  ]);
  if (membri.error) throw membri.error;
  if (deleghe.error) throw deleghe.error;

  const userIds = [...new Set([
    ...membri.data.map(membro => membro.user_id),
    ...firms.map(firm => firm.owner_user_id).filter((id): id is string => !!id),
  ])];
  const profili = userIds.length
    ? await supabase.from("profiles").select("id, email, first_name, last_name").in("id", userIds)
    : null;
  if (profili?.error) throw profili.error;

  const profiloPerId = new Map((profili?.data ?? []).map(profilo => [profilo.id, profilo]));
  const nomeUtente = (id: string | null) => {
    const profilo = id ? profiloPerId.get(id) : undefined;
    return profilo ? [profilo.first_name, profilo.last_name].filter(Boolean).join(" ") || null : null;
  };
  const membriPerStudio = new Map<string, Membro[]>();
  for (const membro of membri.data) {
    const lista = membriPerStudio.get(membro.firm_id) ?? [];
    lista.push({
      user_id: membro.user_id, role: membro.role, status: membro.status,
      name: nomeUtente(membro.user_id), email: profiloPerId.get(membro.user_id)?.email ?? null,
    });
    membriPerStudio.set(membro.firm_id, lista);
  }

  const deleghePerStudio = new Map<string, Delega[]>();
  for (const delega of deleghe.data) {
    const lista = deleghePerStudio.get(delega.firm_id) ?? [];
    lista.push({
      id: delega.id, company_id: delega.company_id, status: delega.status, access_mode: delega.access_mode,
      company_name: delega.company?.name ?? null, company_status: delega.company?.status ?? null,
    });
    deleghePerStudio.set(delega.firm_id, lista);
  }

  return firms.map(firm => {
    const members = membriPerStudio.get(firm.id) ?? [];
    const companies = deleghePerStudio.get(firm.id) ?? [];
    return {
      ...firm,
      owner_email: firm.owner_user_id ? profiloPerId.get(firm.owner_user_id)?.email ?? null : null,
      owner_name: nomeUtente(firm.owner_user_id),
      members,
      members_count: members.filter(m => m.status === "active").length,
      companies,
      deleghe_attive: companies.filter(c => c.status === "active").length,
      inviti: companies.filter(c => c.status === "invited").length,
      deleghe_sospese: companies.filter(c => c.status === "suspended").length,
    };
  });
}

type Studio = Awaited<ReturnType<typeof fetchStudi>>[number];

function attivitaTitolare(studio: Studio, activity: Record<string, ActivityEntry>) {
  return studio.owner_user_id ? activity[studio.owner_user_id] : undefined;
}

function senzaAccessiRecenti(attivita: ActivityEntry | undefined, now: number) {
  if (!attivita) return false;
  const ultima = latestActivity(attivita);
  return ultima ? Date.parse(ultima) <= now - 30 * GIORNO_MS : !!attivita.created_at;
}

function Filtro({ label, value, options, onChange, disabled, suggerimento }: {
  label: string; value: string; options: string[][]; onChange: (value: string) => void; disabled?: boolean; suggerimento?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className={TENDINA_STATO_BARRA} aria-label={label} title={suggerimento}><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map(([id, text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const COLONNE_DELEGHE: ColonnaElenco<Delega>[] = [
  { titolo: "Azienda", cella: (d) => <Link to={`/admin/aziende/${d.company_id}`} className="font-medium hover:underline">{d.company_name ?? "Azienda"}</Link> },
  { titolo: "Accesso", cella: (d) => MODALITA_LABEL.get(d.access_mode) ?? d.access_mode },
  { titolo: "Stato azienda", cella: (d) => companyStatusLabelIt(d.company_status) },
  { titolo: "Delega", telefono: "destra", cella: (d) => <Stato tono={TONO_STATO[d.status]}>{DELEGA_LABEL[d.status] ?? d.status}</Stato> },
];
const COLONNE_MEMBRI: ColonnaElenco<Membro>[] = [
  { titolo: "Nome", cella: (m) => m.name ?? m.email ?? "Membro" },
  { titolo: "Ruolo", cella: (m) => RUOLO_LABEL[m.role] ?? m.role },
  { titolo: "Email", telefono: "intera", cella: (m) => (m.name && m.email) || "—" },
  { titolo: "Stato", telefono: "destra", cella: (m) => <Stato tono={TONO_STATO[m.status]}>{MEMBRO_LABEL[m.status] ?? m.status}</Stato> },
];

function DatiStudio({ studio }: { studio: Studio }) {
  const dati = [
    ["Titolare", studio.owner_name ?? studio.owner_email],
    ["Email dello studio", studio.email],
    ["Partita IVA", studio.vat_number],
    ["Codice fiscale", studio.fiscal_code],
    ["Registrazione", DATA_IT.format(new Date(studio.created_at))],
    ["Contratto", DOCUMENTO_LABEL[studio.contract_status] ?? studio.contract_status],
    ["DPA", DOCUMENTO_LABEL[studio.dpa_status] ?? studio.dpa_status],
  ];
  const ordineDeleghe = ["active", "invited", "suspended"];
  const deleghe = [...studio.companies].sort((a, b) =>
    ordineDeleghe.indexOf(a.status) - ordineDeleghe.indexOf(b.status)
    || (a.company_name ?? "").localeCompare(b.company_name ?? "", "it"),
  );

  return (
    <DettaglioRiga>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border bg-card p-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7">
        {dati.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 break-words text-sm font-medium">{value || "—"}</dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="min-w-0" aria-label="Deleghe aziendali">
          <Riquadro titolo={`Deleghe aziendali (${deleghe.length})`} icona={Building2} pieno
            nota={!deleghe.length && "L’azienda può invitare lo studio da Impostazioni → Persone e accessi → Commercialista."}>
            {deleghe.length > 0 && <ElencoTabella nome="Deleghe aziendali" colonne={COLONNE_DELEGHE} righe={deleghe} chiave={(d) => d.id} />}
          </Riquadro>
        </section>
        <section className="min-w-0" aria-label="Membri dello studio">
          <Riquadro titolo={`Membri dello studio (${studio.members.length})`} icona={Users} pieno nota={!studio.members.length && "Nessun membro associato."}>
            {studio.members.length > 0 && <ElencoTabella nome="Membri dello studio" colonne={COLONNE_MEMBRI} righe={studio.members} chiave={(m) => m.user_id} />}
          </Riquadro>
        </section>
      </div>
    </DettaglioRiga>
  );
}

export default function CommercialistiDashboard() {
  const { permissions } = useSuperAdminPermissions();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [statusTarget, setStatusTarget] = useState<Studio | null>(null);
  const [accessTarget, setAccessTarget] = useState<Studio | null>(null);
  const [editTarget, setEditTarget] = useState<Studio | null>(null);
  const [now] = useState(() => Date.now());
  const query = useQuery({
    queryKey: CHIAVE_STUDI,
    queryFn: fetchStudi,
    enabled: permissions.can_manage_companies,
    retry: retryAuthorizedRead,
    staleTime: 60_000,
  });
  const studi = query.data ?? [];
  const attivita = useAdminActivity(permissions.super_admin ? studi.map(studio => studio.owner_user_id) : []);
  const cerca = params.get("q") ?? "";
  const stato = params.get("stato") ?? "tutti";
  const delega = params.get("delega") ?? "tutte";
  const ordine = params.get("ordine") ?? "recenti";
  const inattivi = params.get("accessi") === "inattivi";
  const filtriAttivi = !!cerca || stato !== "tutti" || delega !== "tutte" || ordine !== "recenti" || inattivi;

  function impostaFiltro(chiave: string, valore: string, predefinito = "") {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (valore === predefinito) next.delete(chiave);
      else next.set(chiave, valore);
      return next;
    }, { replace: true });
  }

  function azzeraFiltri() {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      ["q", "stato", "delega", "ordine", "accessi"].forEach(chiave => next.delete(chiave));
      return next;
    }, { replace: true });
  }

  function aggiorna() {
    void query.refetch();
    if (permissions.super_admin && studi.some(s => s.owner_user_id)) void attivita.refetch();
  }

  const setFirmStatus = useMutation({
    mutationFn: async (studio: Studio) => {
      const status = studio.status === "suspended" ? "active" : "suspended";
      const { data, error } = await supabase.from("accountant_firms").update({ status })
        .eq("id", studio.id).eq("status", studio.status).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Lo stato dello studio è cambiato o non è modificabile.");
      return status;
    },
    onSuccess: status => {
      toast.success(status === "suspended" ? "Studio sospeso" : "Studio riattivato");
      setStatusTarget(null);
      void qc.invalidateQueries({ queryKey: CHIAVE_STUDI });
    },
    onError: error => toast.error("Operazione fallita", { description: error.message }),
  });

  const termine = cerca.trim().toLocaleLowerCase("it");
  const filtrati = studi.filter(studio => {
    if (stato !== "tutti" && studio.status !== stato) return false;
    if (delega === "none" ? studio.companies.length > 0 : delega !== "tutte" && !studio.companies.some(c => c.status === delega)) return false;
    if (inattivi && !senzaAccessiRecenti(attivitaTitolare(studio, attivita.activity), now)) return false;
    return !termine || [
      studio.name, studio.owner_name, studio.owner_email, studio.email, studio.vat_number, studio.fiscal_code,
      ...studio.companies.map(c => c.company_name),
    ].some(value => value?.toLocaleLowerCase("it").includes(termine));
  }).sort((a, b) => {
    if (ordine === "nome") return a.name.localeCompare(b.name, "it");
    if (ordine === "deleghe") return b.deleghe_attive - a.deleghe_attive || a.name.localeCompare(b.name, "it");
    return b.created_at.localeCompare(a.created_at);
  });
  const quantiInattivi = studi.filter(studio => senzaAccessiRecenti(attivitaTitolare(studio, attivita.activity), now)).length;

  if (!permissions.can_manage_companies) return <AccessDenied />;

  const quante = (n: number, tono: TonoNumero) => (n ? <Stato tono={tono}>{n}</Stato> : "—");
  const colonne: ColonnaElenco<Studio>[] = [
    { titolo: "Studio", classe: "max-w-72 truncate", suggerimento: (s) => s.name, cella: (s) => s.name },
    { titolo: "Email", telefono: "intera", classe: "max-w-64 truncate text-muted-foreground", suggerimento: (s) => s.email ?? s.owner_email, cella: (s) => s.email ?? s.owner_email ?? "—" },
    { titolo: "Stato", telefono: "destra", cella: (s) => <Stato tono={TONO_STATO[s.status]}>{STUDIO_LABEL[s.status] ?? s.status}</Stato> },
    { titolo: "Deleghe attive", numero: true, cella: (s) => s.deleghe_attive },
    { titolo: "Inviti", numero: true, cella: (s) => quante(s.inviti, "attenzione") },
    { titolo: "Sospese", numero: true, cella: (s) => quante(s.deleghe_sospese, "spento") },
    { titolo: "Ultimo accesso titolare", cella: (studio) => {
      const datoAttivita = attivitaTitolare(studio, attivita.activity);
      const ultimoAccesso = latestActivity(datoAttivita);
      return ultimoAccesso || datoAttivita?.created_at || (studio.owner_user_id && attivita.isLoading)
        ? <LastAccessBadge lastSeen={ultimoAccesso} nowMs={now} loading={attivita.isLoading} />
        : <span className="text-xs text-muted-foreground">{studio.owner_user_id ? "Accesso non disponibile" : "Titolare non associato"}</span>;
    } },
  ];

  const comandi = (studio: Studio) => (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Azioni per ${studio.name}`}>
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => setEditTarget(studio)}>
          <Pencil className="mr-2 size-4" /> Modifica anagrafica
        </DropdownMenuItem>
        {permissions.super_admin && (
          <DropdownMenuItem disabled={!studio.owner_email} onSelect={() => setAccessTarget(studio)}>
            <KeyRound className="mr-2 size-4" /> Gestisci accesso titolare
          </DropdownMenuItem>
        )}
        {(studio.status === "active" || studio.status === "suspended") && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setStatusTarget(studio)} className={studio.status === "active" ? "text-destructive" : undefined}>
            {studio.status === "active" ? <><Ban className="mr-2 size-4" /> Sospendi studio</> : <><Play className="mr-2 size-4" /> Riattiva studio</>}
          </DropdownMenuItem>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <PaginaAzienda titolo="Commercialisti" icona={Calculator} azioni={<BottoneAggiorna onClick={aggiorna} inCorso={query.isFetching} />}>
      {query.isError && (
        <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={aggiorna}>Riprova</Button>}>Impossibile aggiornare studi, deleghe e membri.</Avviso>
      )}
      {query.isLoading && <Skeleton className="h-40 w-full" />}
      {query.isSuccess && !studi.length && (
        <Card><StatoVuoto icona={Calculator} titolo="Nessuno studio registrato" testo="Gli studi possono registrarsi o ricevere un invito da un’azienda." /></Card>
      )}

      {studi.length > 0 && <>
        <CommercialistiAnalytics studi={studi} filtri={{ attivi: stato === "active", inviti: delega === "invited" }}
          onAttivi={() => impostaFiltro("stato", stato === "active" ? "tutti" : "active", "tutti")}
          onInviti={() => impostaFiltro("delega", delega === "invited" ? "tutte" : "invited", "tutte")} />

        <BarraElenco label="Filtri degli studi" classeFiltri={FILTRI_A_CAPO}
          sotto={<div className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            <p aria-live="polite">{filtrati.length} di {studi.length} studi</p>
            {attivita.isError && <p role="status">Dati sull’ultimo accesso al momento indisponibili.</p>}
          </div>}>
          <CampoRicerca etichetta="Cerca studi e aziende" placeholder="Studio, email, P.IVA o azienda" valore={cerca} onCambia={value => impostaFiltro("q", value)} rigaIntera />
          <Filtro label="Stato dello studio" value={stato} options={[["tutti", "Tutti gli studi"], ...FILTRI_STUDIO]}
            onChange={value => impostaFiltro("stato", value, "tutti")} />
          <Filtro label="Stato delle deleghe" value={delega} options={[["tutte", "Tutte le deleghe"], ...FILTRI_DELEGA]}
            onChange={value => impostaFiltro("delega", value, "tutte")} />
          {permissions.super_admin && (
            <Filtro label="Accessi del titolare" value={inattivi ? "inattivi" : "tutti"} disabled={attivita.isLoading || attivita.isError}
              suggerimento="Titolari senza accessi negli ultimi 30 giorni o mai entrati"
              options={[["tutti", "Tutti gli accessi"], ["inattivi", `Inattivi o mai entrati${attivita.isLoading || attivita.isError ? "" : ` (${quantiInattivi})`}`]]}
              onChange={value => impostaFiltro("accessi", value, "tutti")} />
          )}
          <Filtro label="Ordina studi" value={ordine} options={ORDINI}
            onChange={value => impostaFiltro("ordine", value, "recenti")} />
          {filtriAttivi && <Button variant="ghost" size="sm" className="h-8 shrink-0 px-2 text-xs" onClick={azzeraFiltri}><X className="size-3.5" aria-hidden="true" />Azzera filtri</Button>}
        </BarraElenco>

        <Card className={SCHEDA_ELENCO}>
          {filtrati.length
            ? <ElencoTabella nome="Elenco studi" colonne={colonne} righe={filtrati} chiave={(s) => s.id} comandi={comandi} dettaglio={(s) => <DatiStudio studio={s} />} />
            : <p className="p-6 text-center text-sm text-muted-foreground">Nessuno studio corrisponde ai filtri.</p>}
        </Card>
      </>}

      <AlertDialog open={!!statusTarget} onOpenChange={open => { if (!open && !setFirmStatus.isPending) setStatusTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{statusTarget?.status === "suspended" ? "Riattivare" : "Sospendere"} {statusTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Aggiorni lo stato dello studio. Per modificare una delega, apri la scheda della relativa azienda.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={setFirmStatus.isPending}>Annulla</AlertDialogCancel>
            <Button variant={statusTarget?.status === "active" ? "destructive" : "default"} disabled={!statusTarget || setFirmStatus.isPending}
              onClick={() => { if (statusTarget) setFirmStatus.mutate(statusTarget); }}>
              {statusTarget?.status === "suspended" ? "Riattiva studio" : "Sospendi studio"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AccessControlDialog open={!!accessTarget} onOpenChange={open => { if (!open) setAccessTarget(null); }}
        email={accessTarget?.owner_email ?? null} label={accessTarget?.name}
        onChanged={() => qc.invalidateQueries({ queryKey: CHIAVE_STUDI })} />

      <EditEntityDialog
        open={!!editTarget} onOpenChange={open => { if (!open) setEditTarget(null); }}
        title={editTarget ? `Anagrafica · ${editTarget.name}` : "Anagrafica studio"}
        fields={[
          { key: "name", label: "Ragione sociale", required: true, maxLength: 120 },
          { key: "email", label: "Email dello studio", type: "email", maxLength: 254 },
          { key: "vat_number", label: "Partita IVA", maxLength: 20 },
          { key: "fiscal_code", label: "Codice fiscale", maxLength: 16 },
        ]}
        initial={{
          name: editTarget?.name ?? "", email: editTarget?.email ?? "",
          vat_number: editTarget?.vat_number ?? "", fiscal_code: editTarget?.fiscal_code ?? "",
        }}
        onSave={async v => {
          if (!editTarget) return;
          const { data, error } = await supabase.from("accountant_firms").update({
            name: v.name.trim(),
            email: v.email.trim().toLowerCase() || null,
            vat_number: v.vat_number.trim() || null,
            fiscal_code: v.fiscal_code.trim().toUpperCase() || null,
          }).eq("id", editTarget.id).select("id").maybeSingle();
          if (error) throw error;
          if (!data) throw new Error("Lo studio non è più disponibile o non è modificabile.");
          toast.success("Anagrafica aggiornata");
          await qc.invalidateQueries({ queryKey: CHIAVE_STUDI });
        }}
      />
    </PaginaAzienda>
  );
}
