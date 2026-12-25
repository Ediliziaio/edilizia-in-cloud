import { isCompanyMemberInactive } from "@/lib/companyAdminState";
import { useState, useMemo, type ReactNode } from "react";
import { escapeCsvCell } from "@/lib/csvExport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Shield, Plus, Loader2, KeyRound, Search, MoreHorizontal, Trash2, Key, Users, RefreshCw, Download } from "lucide-react";
import { format, differenceInDays } from "date-fns";
import { formatCurrency } from "@/lib/formatters";
import { PERMISSION_LABELS, commissionTypeLabels } from "@/lib/adminConstants";
import type { StaffPermissions } from "@/components/users/PermissionsDialog";
import { DEFAULT_PERMISSIONS } from "@/components/users/permissionsDefaults";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Riquadro, TabellaScheda, type ColonnaScheda } from "./Riquadro";

type Filtro = "tutti" | "inattivi" | "senza-login" | "entrambi";

interface PersonFields {
  id: string;
  user_id?: string | null;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  created_at?: string | null;
  last_login_at?: string | null;
}

interface StaffMember extends PersonFields {
  permissions?: Partial<StaffPermissions> | null;
}

interface SalespersonMember extends PersonFields {
  commission_type: string;
  commission_value: number;
  is_active?: boolean | null;
}

interface EmployeeMember extends PersonFields {
  monthly_hours: number;
  gross_salary: number;
  net_salary: number;
  is_active?: boolean | null;
}

interface TeamData {
  admins: PersonFields[];
  staff: StaffMember[];
  salespeople: SalespersonMember[];
  employees: EmployeeMember[];
}

interface CompanyTeamTabProps {
  teamData: TeamData | null | undefined;
  totalTeam: number;
  onCreateStaff: () => void;
  onCreateAdmin?: () => void;
  onCreateSalesperson: () => void;
  onCreateEmployee: () => void;
  onEditPermissions: (user: { id: string; name: string; permissions: StaffPermissions }) => void;
  onCreateAccount: (type: "salesperson" | "employee", entityId: string, email: string, name: string) => void;
  creatingAccountFor: string | null;
  onDeleteUser?: (userId: string, name: string) => void;
  onResetPassword?: (userId: string, name: string) => void;
  isDeletingUser?: boolean;
  isResettingPassword?: boolean;
  isRefreshing?: boolean;
  onRefresh?: () => void;
}

function getActivePermissions(permissions?: Partial<StaffPermissions> | null) {
  if (!permissions) return [];
  return Object.entries(PERMISSION_LABELS)
    .filter(([key]) => permissions[key as keyof StaffPermissions] === true)
    .map(([, label]) => label);
}

/** Verde se è entrato da poco, arancio dopo due settimane: gli altri in grigio. */
function UltimoAccesso({ quando }: { quando?: string | null }) {
  if (!quando) return <span className="text-muted-foreground">Mai</span>;
  const giorni = differenceInDays(new Date(), new Date(quando));
  return (
    <span className={cn(giorni <= 3 ? "text-emerald-700 dark:text-emerald-400" : giorni <= 14 ? "text-muted-foreground" : "font-medium text-orange-700 dark:text-orange-300")}>
      {giorni === 0 ? "Oggi" : `${giorni} gg fa`}
    </span>
  );
}

function getDisplayName(member: PersonFields): string {
  const name = `${member.first_name || ""} ${member.last_name || ""}`.trim();
  return name || member.email || "Senza nome";
}

function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return format(date, "dd/MM/yyyy");
}

function matchesSearch(member: PersonFields, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  const name = getDisplayName(member).toLowerCase();
  const email = (member.email || "").toLowerCase();
  return name.includes(q) || email.includes(q);
}

/** True se `last_login_at` è > N giorni fa (o assente). */
function isInactive(member: PersonFields, daysThreshold = 30): boolean {
  return isCompanyMemberInactive(member, daysThreshold);
}

const VUOTO = <span className="text-muted-foreground">—</span>;

function EmailLink({ email }: { email?: string | null }) {
  return email ? <a href={`mailto:${email}`} className="text-muted-foreground hover:text-foreground hover:underline">{email}</a> : VUOTO;
}

function PhoneLink({ phone }: { phone?: string | null }) {
  return phone ? <a href={`tel:${phone.replace(/\s/g, "")}`} className="tabular-nums text-muted-foreground hover:text-foreground hover:underline">{phone}</a> : VUOTO;
}

const accountLogin = (m: PersonFields) => (m.user_id ? <span className="text-emerald-700 dark:text-emerald-400">Attivo</span> : <span className="text-muted-foreground">No account</span>);
const statoPersona = (m: { is_active?: boolean | null }) => (m.is_active ? "Attivo" : <span className="text-destructive">Inattivo</span>);
const provvigione = (m: SalespersonMember) => (m.commission_type === "fixed_per_order" ? formatCurrency(m.commission_value) : `${m.commission_value.toLocaleString("it-IT")}%`);
/** «% sul venduto» senza il %, che sta già accanto al numero. */
const calcolo = (m: SalespersonMember) => (commissionTypeLabels[m.commission_type] || m.commission_type).replace(/^% /, "");

/** Un gruppo di persone: titolo col numero, «Aggiungi» e la tabella. */
function Gruppo<T extends PersonFields>({ titolo, vuoto, nessuno, filtrato, righe, colonne, telefono, onAggiungi }: {
  titolo: string; vuoto: string; nessuno: string; filtrato: boolean; righe: T[]; colonne: ColonnaScheda<T>[];
  /** Sul telefono, dopo nome e azioni: i dati propri del gruppo. */ telefono: (m: T) => ReactNode;
  onAggiungi?: () => void;
}) {
  const azioni = colonne[colonne.length - 1];
  return (
    <Riquadro titolo={titolo} nota={righe.length} destra={onAggiungi && (
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={onAggiungi} aria-label={`Aggiungi: ${titolo}`}><Plus />Aggiungi</Button>
    )}>
      {righe.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">{filtrato ? nessuno : vuoto}</p>
      ) : (
        <TabellaScheda colonne={colonne} righe={righe} chiave={(m) => m.id} telefono={(m) => (
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{getDisplayName(m)}</p>
              <p className="truncate text-xs"><EmailLink email={m.email} /></p>
              <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">{m.phone && <span><PhoneLink phone={m.phone} /></span>}{telefono(m)}</div>
            </div>
            {azioni.nome === AZIONI && azioni.cella(m)}
          </div>
        )} />
      )}
    </Riquadro>
  );
}

const AZIONI = "Azioni";
const nome: ColonnaScheda<PersonFields> = { nome: "Nome", cella: getDisplayName, classe: "max-w-[9rem] truncate font-medium xl:max-w-[14rem]", title: getDisplayName };
const email: ColonnaScheda<PersonFields> = { nome: "Email", cella: (m) => <EmailLink email={m.email} />, classe: "max-w-[7rem] truncate xl:max-w-[18rem]", title: (m) => m.email ?? undefined };
const telefono: ColonnaScheda<PersonFields> = { nome: "Telefono", cella: (m) => <PhoneLink phone={m.phone} /> };
const accesso: ColonnaScheda<PersonFields> = { nome: "Ultimo accesso", cella: (m) => <UltimoAccesso quando={m.last_login_at} /> };
const creato: ColonnaScheda<PersonFields> = { nome: "Creato il", cella: (m) => formatDate(m.created_at), destra: true };

/** CSV escape RFC 4180 + anti formula-injection (separatore ,) */
function csvEscape(v: string | number | null | undefined): string {
  return escapeCsvCell(v, ",");
}

export function CompanyTeamTab({
  teamData, totalTeam,
  onCreateStaff, onCreateAdmin, onCreateSalesperson, onCreateEmployee,
  onEditPermissions, onCreateAccount, creatingAccountFor,
  onDeleteUser, onResetPassword, isDeletingUser, isResettingPassword: _isResettingPassword,
  isRefreshing, onRefresh,
}: CompanyTeamTabProps) {
  const [search, setSearch] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("tutti");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);

  const filtered = useMemo(() => {
    if (!teamData) return { admins: [], staff: [], salespeople: [], employees: [] };
    const applyFilters = <T extends PersonFields>(rows: T[]): T[] => {
      return rows.filter((m) => {
        if (!matchesSearch(m, search)) return false;
        if (filtro !== "tutti" && filtro !== "senza-login" && !isInactive(m)) return false;
        if (filtro !== "tutti" && filtro !== "inattivi" && !!m.user_id) return false;
        return true;
      });
    };
    return {
      admins: applyFilters(teamData.admins),
      staff: applyFilters(teamData.staff),
      salespeople: applyFilters(teamData.salespeople),
      employees: applyFilters(teamData.employees),
    };
  }, [teamData, search, filtro]);

  // === KPI compute ===
  const kpi = useMemo(() => {
    if (!teamData) {
      return {
        withAccount: 0,
        withoutAccount: 0,
        active7d: 0,
        inactive30d: 0,
        totalPayrollGross: 0,
      };
    }
    const allMembers: PersonFields[] = [
      ...teamData.admins,
      ...teamData.staff,
      ...teamData.salespeople,
      ...teamData.employees,
    ];
    const accountIds = new Set<string>();
    teamData.admins.forEach((m) => accountIds.add(m.id));
    teamData.staff.forEach((m) => accountIds.add(m.id));
    teamData.salespeople.forEach((m) => {
      if (m.user_id) accountIds.add(m.user_id);
    });
    teamData.employees.forEach((m) => {
      if (m.user_id) accountIds.add(m.user_id);
    });
    const withAccount = accountIds.size;

    const active7d = allMembers.filter(
      (m) =>
        m.last_login_at &&
        differenceInDays(new Date(), new Date(m.last_login_at)) <= 7,
    ).length;
    const inactive30d = allMembers.filter((m) => isInactive(m, 30)).length;
    const totalPayrollGross = teamData.employees.reduce(
      (sum, e) => sum + (e.gross_salary ?? 0),
      0,
    );

    return {
      withAccount,
      withoutAccount: Math.max(0, totalTeam - withAccount),
      active7d,
      inactive30d,
      totalPayrollGross,
    };
  }, [teamData, totalTeam]);

  // === CSV Export ===
  const handleExportCsv = () => {
    if (!teamData) return;
    const rows: Array<{
      role: string;
      name: string;
      email: string;
      phone: string;
      last_login: string;
      created: string;
      account: string;
      extra: string;
    }> = [];

    teamData.admins.forEach((m) =>
      rows.push({
        role: "Admin",
        name: getDisplayName(m),
        email: m.email ?? "",
        phone: m.phone ?? "",
        last_login: m.last_login_at
          ? format(new Date(m.last_login_at), "yyyy-MM-dd HH:mm")
          : "",
        created: m.created_at ? format(new Date(m.created_at), "yyyy-MM-dd") : "",
        account: "Sì",
        extra: "",
      }),
    );
    teamData.staff.forEach((m) => {
      const perms = getActivePermissions(m.permissions);
      rows.push({
        role: "Staff",
        name: getDisplayName(m),
        email: m.email ?? "",
        phone: m.phone ?? "",
        last_login: m.last_login_at
          ? format(new Date(m.last_login_at), "yyyy-MM-dd HH:mm")
          : "",
        created: m.created_at ? format(new Date(m.created_at), "yyyy-MM-dd") : "",
        account: "Sì",
        extra: `Permessi: ${perms.join(" | ") || "Nessuno"}`,
      });
    });
    teamData.salespeople.forEach((m) =>
      rows.push({
        role: "Venditore",
        name: getDisplayName(m),
        email: m.email ?? "",
        phone: m.phone ?? "",
        last_login: m.last_login_at
          ? format(new Date(m.last_login_at), "yyyy-MM-dd HH:mm")
          : "",
        created: m.created_at ? format(new Date(m.created_at), "yyyy-MM-dd") : "",
        account: m.user_id ? "Sì" : "No",
        extra: `Provvigione: ${
          m.commission_type === "fixed_per_order"
            ? formatCurrency(m.commission_value)
            : `${m.commission_value}%`
        } (${commissionTypeLabels[m.commission_type] || m.commission_type})`,
      }),
    );
    teamData.employees.forEach((m) =>
      rows.push({
        role: "Dipendente",
        name: getDisplayName(m),
        email: m.email ?? "",
        phone: m.phone ?? "",
        last_login: m.last_login_at
          ? format(new Date(m.last_login_at), "yyyy-MM-dd HH:mm")
          : "",
        created: m.created_at ? format(new Date(m.created_at), "yyyy-MM-dd") : "",
        account: m.user_id ? "Sì" : "No",
        extra: `${m.monthly_hours}h · Lordo ${formatCurrency(m.gross_salary)} · Netto ${formatCurrency(m.net_salary)}`,
      }),
    );

    const headers = [
      "Ruolo", "Nome", "Email", "Telefono", "Ultimo accesso", "Creato", "Account", "Extra",
    ];
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
        [
          csvEscape(r.role),
          csvEscape(r.name),
          csvEscape(r.email),
          csvEscape(r.phone),
          csvEscape(r.last_login),
          csvEscape(r.created),
          csvEscape(r.account),
          csvEscape(r.extra),
        ].join(","),
      ),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `team-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Esportate ${rows.length} persone`);
  };

  const hasActiveFilters = !!search || filtro !== "tutti";

  /** Menu ⋯ con reset password ed elimina: solo per chi ha un accesso. */
  const menu = (m: PersonFields, userId: string | null | undefined) => userId && (onDeleteUser || onResetPassword) && (
    <MemberActions
      userId={userId}
      name={getDisplayName(m)}
      hasAccount
      onDelete={onDeleteUser ? () => setDeleteTarget({ id: userId, name: getDisplayName(m) }) : undefined}
      onResetPassword={onResetPassword}
    />
  );
  const creaAccount = (tipo: "salesperson" | "employee", m: PersonFields) => !m.user_id && m.email && (
    <Button size="sm" variant="ghost" className={BOTTONE_SECONDARIO} disabled={creatingAccountFor === m.id} onClick={() => onCreateAccount(tipo, m.id, m.email!, getDisplayName(m))}>
      {creatingAccountFor === m.id ? <Loader2 className="animate-spin" /> : <KeyRound />}Crea Account
    </Button>
  );
  const azioni = <T extends PersonFields>(cella: (m: T) => ReactNode): ColonnaScheda<T> => ({
    nome: AZIONI, destra: true, classe: "py-0.5", cella: (m) => <div className="flex items-center justify-end gap-1">{cella(m)}</div>,
  });

  return (
    <div className="space-y-3">
      <NumeriPagina titolo="Persone" icona={Users} numeri={[
        { nome: "Totale", valore: totalTeam, spiega: "Persone uniche: lo staff interno non include venditori o dipendenti che hanno un account operativo." },
        { nome: "Account login", valore: kpi.withAccount },
        { nome: "Attivi 7gg", valore: kpi.active7d },
        { nome: "Inattivi >30gg", valore: kpi.inactive30d, tono: "attenzione" },
        { nome: "Lordo dipendenti/mese", valore: kpi.totalPayrollGross > 0 ? formatCurrency(kpi.totalPayrollGross) : "—" },
      ]} />

      <BarraElenco label="Filtri persone" destra={<>
        {/* Esportazione solo da computer: sul telefono niente CSV. */}
        <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={!teamData || totalTeam === 0} className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")}><Download />CSV</Button>
        {onRefresh && (
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={onRefresh} disabled={isRefreshing} title="Aggiorna team" aria-label="Aggiorna team">
            <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
          </Button>
        )}
      </>}>
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca per nome o email" placeholder="Cerca per nome o email..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <Select value={filtro} onValueChange={(v) => setFiltro(v as Filtro)}>
          <SelectTrigger aria-label="Accesso delle persone" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">Tutte le persone</SelectItem>
            <SelectItem value="inattivi">Solo inattivi (&gt;30gg) · {kpi.inactive30d}</SelectItem>
            <SelectItem value="senza-login">Senza login · {kpi.withoutAccount}</SelectItem>
            <SelectItem value="entrambi">Inattivi e senza login</SelectItem>
          </SelectContent>
        </Select>
        {hasActiveFilters && <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={() => { setSearch(""); setFiltro("tutti"); }}>Reset filtri</Button>}
      </BarraElenco>

      <Gruppo<PersonFields>
        titolo="Admin Azienda" vuoto="Nessun admin trovato" nessuno="Nessun admin con i filtri correnti" filtrato={hasActiveFilters}
        righe={filtered.admins} onAggiungi={onCreateAdmin}
        telefono={(m) => <UltimoAccesso quando={m.last_login_at} />}
        colonne={[nome, email, telefono, accesso, creato, ...(onDeleteUser || onResetPassword ? [azioni<PersonFields>((m) => menu(m, m.user_id || m.id))] : [])]}
      />

      <Gruppo<StaffMember>
        titolo="Staff" vuoto="Nessun membro staff" nessuno="Nessun membro staff con i filtri correnti" filtrato={hasActiveFilters}
        righe={filtered.staff} onAggiungi={onCreateStaff}
        telefono={(m) => <><UltimoAccesso quando={m.last_login_at} /><span className="line-clamp-2">{getActivePermissions(m.permissions).join(", ") || "Nessun permesso"}</span></>}
        colonne={[
          nome, email,
          {
            nome: "Permessi", classe: "max-w-[9rem] truncate xl:max-w-[24rem]",
            title: (m) => getActivePermissions(m.permissions).join(", "),
            cella: (m) => {
              const permessi = getActivePermissions(m.permissions);
              return permessi.length ? <><b className="font-medium tabular-nums">{permessi.length}</b> <span className="text-muted-foreground">· {permessi.join(", ")}</span></> : <span className="text-muted-foreground">Nessun permesso</span>;
            },
          },
          accesso, creato,
          azioni<StaffMember>((m) => <>
            <Button size="sm" variant="ghost" className={BOTTONE_SECONDARIO} onClick={() => onEditPermissions({ id: m.id, name: getDisplayName(m), permissions: { ...DEFAULT_PERMISSIONS, ...m.permissions } })}>
              <Shield />Permessi
            </Button>
            {menu(m, m.id)}
          </>),
        ]}
      />

      <Gruppo<SalespersonMember>
        titolo="Venditori" vuoto="Nessun venditore" nessuno="Nessun venditore con i filtri correnti" filtrato={hasActiveFilters}
        righe={filtered.salespeople} onAggiungi={onCreateSalesperson}
        telefono={(m) => <><span>{provvigione(m)} {calcolo(m)}</span><span>Login: {accountLogin(m)}</span>{statoPersona(m)}</>}
        colonne={[
          nome, email, telefono,
          { nome: "Provvigione", destra: true, cella: provvigione },
          { nome: "Calcolata su", cella: calcolo },
          { nome: "Account", cella: accountLogin },
          { nome: "Stato", cella: statoPersona },
          azioni<SalespersonMember>((m) => <>{creaAccount("salesperson", m)}{menu(m, m.user_id)}</>),
        ]}
      />

      <Gruppo<EmployeeMember>
        titolo="Dipendenti" vuoto="Nessun dipendente" nessuno="Nessun dipendente con i filtri correnti" filtrato={hasActiveFilters}
        righe={filtered.employees} onAggiungi={onCreateEmployee}
        telefono={(m) => <><span>{m.monthly_hours} h/mese</span><span>Lordo {formatCurrency(m.gross_salary)}</span><span>Netto {formatCurrency(m.net_salary)}</span><span>Login: {accountLogin(m)}</span>{statoPersona(m)}</>}
        colonne={[
          nome, email, telefono,
          { nome: "Ore/mese", destra: true, cella: (m) => `${m.monthly_hours}h` },
          { nome: "Lordo", destra: true, cella: (m) => formatCurrency(m.gross_salary) },
          { nome: "Netto", destra: true, cella: (m) => formatCurrency(m.net_salary) },
          { nome: "Account", cella: accountLogin },
          { nome: "Stato", cella: statoPersona },
          azioni<EmployeeMember>((m) => <>{creaAccount("employee", m)}{menu(m, m.user_id)}</>),
        ]}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Elimina {deleteTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              L'account login verrà rimosso dall'azienda. Se è collegato a un venditore o
              dipendente, la scheda operativa resta nel team come persona senza login.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              disabled={isDeletingUser}
              onClick={() => {
                if (deleteTarget && onDeleteUser) {
                  onDeleteUser(deleteTarget.id, deleteTarget.name);
                }
                setDeleteTarget(null);
              }}
            >
              {isDeletingUser && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              <Trash2 className="h-4 w-4 mr-2" />
              Elimina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ─── Row-level actions dropdown ────────────────────────────────────────────────

function MemberActions({
  userId, name, hasAccount,
  onDelete, onResetPassword,
}: {
  userId: string;
  name: string;
  hasAccount: boolean;
  onDelete?: () => void;
  onResetPassword?: (userId: string, name: string) => void;
}) {
  // Conferma prima del reset password: l'azione è irreversibile (genera una
  // nuova password, invalida quella esistente e la invia via email). Prima
  // partiva subito al click del menu → rischio lockout accidentale di un utente.
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Azioni per ${name}`}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {hasAccount && onResetPassword && (
            <DropdownMenuItem onClick={() => setConfirmReset(true)}>
              <Key className="h-4 w-4 mr-2" />
              Reset Password
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              {onResetPassword && <DropdownMenuSeparator />}
              <DropdownMenuItem
                onClick={onDelete}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Elimina Utente
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Resettare la password di {name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Verrà generata una nuova password sicura e inviata via email all'utente.
              La password attuale smetterà di funzionare subito. L'azione non è reversibile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => onResetPassword?.(userId, name)}>
              Reset Password
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
