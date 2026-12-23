import { CalendarBrand } from "@/components/integrations/CalendarBrand";
import { commercialRpc } from "@/lib/commercial/api";
import { useState, useMemo, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ChevronLeft, ChevronRight, Search, CalendarX, Inbox, User, UserCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import type { MarketingAppointment } from "@/types/marketingCalendar";
import { RigaMobile } from "@/components/mobile/FiltriMobile";
import { useGoogleCalendarSync } from "@/hooks/useGoogleCalendarSync";
import { useAppleCalendarSync } from "@/hooks/useAppleCalendarSync";
import {
  MARKETING_APPOINTMENT_FOLLOW_UP_STATUSES,
  MARKETING_APPOINTMENT_STATUS_OPTIONS,
} from "@/lib/marketingAppointmentStatus";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  appointments: MarketingAppointment[];
  readOnly?: boolean;
  showAllInitially?: boolean;
  onRefresh: () => void;
  onClickAppointment: (apt: MarketingAppointment) => void;
}

const ROWS_OPTIONS = [10, 25, 50];
const FOLLOW_UP_STATUS_SET = new Set<string>(MARKETING_APPOINTMENT_FOLLOW_UP_STATUSES);

export default function MarketingAppointmentsList({ appointments, onRefresh, onClickAppointment, showAllInitially = false, readOnly = false }: Props) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const googleSync = useGoogleCalendarSync();
  const appleSync = useAppleCalendarSync();
  const [subTab, setSubTab] = useState<"esito" | "prossimo" | "followup" | "annullato" | "tutti">(showAllInitially ? "tutti" : "prossimo");
  const [sort, setSort] = useState<{key:"title"|"appointment_date"|"assigned_name"|"calendar_name"|"status"|"contact_name"; desc:boolean}>({key:"appointment_date",desc:false});
  const sortable = (key:typeof sort.key, label:string) => (
    <button className="whitespace-nowrap hover:text-primary" type="button" onClick={()=>{
      setSort({key,desc:sort.key === key && !sort.desc}); setPage(0);
    }}>{label} {sort.key === key ? sort.desc ? "↓" : "↑" : "↕"}</button>
  );
  const [unlinked, setUnlinked] = useState(false);
  const [search, setSearch] = useState("");
  const [requestedPage, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [origin, setOrigin] = useState<"all"|"crm"|"google">("all");
  const byOrigin = useMemo(() => origin==="all" ? appointments : appointments.filter(a=>a.calendarOrigin===origin), [appointments, origin]);
  const originLabel = (a:MarketingAppointment) => a.calendarOrigin==="google" ? tr("Google Calendar") : a.calendarOrigin==="crm" ? tr("Gestionale") : "—";

  const oggi = format(new Date(), "yyyy-MM-dd");
  const senzaEsito = useCallback((a: MarketingAppointment) =>
    a.appointment_date < oggi && !a.is_blocked_slot && !a.is_completed && a.status === "confermato", [oggi]);
  const filtered = useMemo(() => {
    let list = [...byOrigin];

    if (subTab === "prossimo") {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      list = list.filter(
        (a) => a.status !== "annullato" && parseISO(a.appointment_date).getTime() >= todayStart.getTime()
      );
    } else if (subTab === "esito") {
      list = list.filter(senzaEsito);
    } else if (subTab === "followup") {
      list = list.filter((a) => FOLLOW_UP_STATUS_SET.has(a.status));
    } else if (subTab === "annullato") {
      list = list.filter((a) => a.status === "annullato");
    }

    if (unlinked) list = list.filter(a => !a.contact_id && !a.is_blocked_slot);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          [a.contact_name, a.assigned_name, a.calendar_name, a.formatted_address].some(name => name?.toLowerCase().includes(q))
      );
    }

    return list.sort((a,b) => {
      const primary = (a[sort.key] || "").localeCompare(b[sort.key] || "", "it", {numeric:true});
      const time = a.appointment_date.localeCompare(b.appointment_date) ||
        (a.appointment_time ?? "24:00").localeCompare(b.appointment_time ?? "24:00");
      return (primary || time) * (sort.desc ? -1 : 1);
    });
  }, [byOrigin, subTab, search, unlinked, sort, senzaEsito]);

  const totalPages = Math.ceil(filtered.length / rowsPerPage);
  const page = Math.min(requestedPage, Math.max(0, totalPages - 1));
  const paged = filtered.slice(page * rowsPerPage, (page + 1) * rowsPerPage);

  const syncExternalCalendarsForStatus = useCallback(async (appointmentId: string, status: string) => {
    const tasks: Promise<unknown>[] = [];
    const shouldDelete = status === "annullato";

    // Chi clicca puo' non avere Google: basta che ce l'abbia il responsabile
    // del calendario o l'account agganciato — lo risolve la edge.
    if (googleSync.hasGoogleConnection || googleSync.hasAnyCompanyGoogleConnection) {
      tasks.push((async () => {
        if (shouldDelete) return googleSync.deleteEvent(appointmentId);
        return googleSync.updateEvent(appointmentId);
      })());
    }

    if (appleSync.hasAppleConnection) {
      tasks.push((async () => {
        if (shouldDelete) return appleSync.deleteEvent(appointmentId);
        return appleSync.updateEvent(appointmentId);
      })());
    }

    if (tasks.length > 0) await Promise.allSettled(tasks);
  }, [appleSync, googleSync]);

  const handleStatusChange = async (id: string, newStatus: string) => {
    if (readOnly) return;
    if (!companyId) {
      toast({ title: tr("Azienda non disponibile"), variant: "destructive" });
      return;
    }
    const current = appointments.find(a => a.id === id);
    if (!current || current.status === newStatus) return;
    try {
      let managed = false;
      if (newStatus === "annullato") {
        const result = await commercialRpc<{id: string; outbox_managed: boolean}>("commercial_cancel_booking", {
          p_appointment: id, p_company_id: companyId,
        });
        if (result?.id !== id) throw new Error(tr("Appuntamento non modificabile: ricarica la lista e riprova."));
        managed = result.outbox_managed;
      } else {
        const { data: saved, error } = await supabase.from("appointments").update({status: newStatus})
          .eq("company_id", companyId).eq("id", id).eq("status", current.status)
          .select("id,booking_outbox_managed").single();
        if (error || !saved?.id) throw new Error(error?.message || tr("Appuntamento non modificabile: ricarica la lista e riprova."));
        managed = saved.booking_outbox_managed && current.status === "annullato";
      }
      if (!managed) void syncExternalCalendarsForStatus(id, newStatus);
      toast({ title: tr("Stato aggiornato") });
      onRefresh();
    } catch (error) {
      toast({ title: tr("Stato non aggiornato"), description: error instanceof Error ? error.message : tr("Appuntamento non modificabile: ricarica la lista e riprova."), variant: "destructive" });
    }
  };

  // Count per tab — evita re-eseguire il filter multiple volte
  const counts = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const prossimo = byOrigin.filter(
      (a) => a.status !== "annullato" && parseISO(a.appointment_date).getTime() >= todayStart.getTime()
    ).length;
    const followup = byOrigin.filter((a) => FOLLOW_UP_STATUS_SET.has(a.status)).length;
    const annullato = byOrigin.filter((a) => a.status === "annullato").length;
    return { prossimo, followup, annullato, tutti: byOrigin.length };
  }, [byOrigin]);

  const subTabs = [
    { key: "prossimo" as const, label: tr("Prossimi"), count: counts.prossimo },
    { key: "esito" as const, label: tr("Senza esito"), count: byOrigin.filter(senzaEsito).length },
    { key: "followup" as const, label: tr("Da seguire"), count: counts.followup },
    { key: "annullato" as const, label: tr("Annullati"), count: counts.annullato },
    { key: "tutti" as const, label: tr("Tutti"), count: counts.tutti },
  ];

  return (
    <div className="space-y-4 max-sm:space-y-3">
      {/* Sub-tabs con count badge — telefono: scorrimento orizzontale, più strette. */}
      <div className="flex items-center w-fit max-w-full gap-1 overflow-x-auto rounded-xl border bg-card p-1 max-sm:w-full max-sm:gap-0">
        {subTabs.map((t) => {
          const active = subTab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => {
                setSubTab(t.key);
                setPage(0);
              }}
              className={cn(
                "tap-compact inline-flex items-center gap-1.5 rounded-[0.55rem] border py-1.5 px-3 text-sm font-semibold transition-colors max-sm:flex-1 max-sm:justify-center max-sm:gap-1 max-sm:whitespace-nowrap max-sm:px-1 max-sm:text-xs",
                active
                  ? "border-orange-100 bg-orange-50 font-bold text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white"
                  : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {t.label}
              <span
                className={cn(
                  "inline-flex items-center justify-center text-[10px] rounded px-1.5 py-0.5 tabular-nums font-semibold",
                  active
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search */}
      <div className="flex flex-wrap items-center gap-3">
      <div role="group" aria-label={tr("Origine")} className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
        {(["all","crm","google"] as const).map(key=>(
          <button type="button" key={key} aria-pressed={origin===key} onClick={()=>{setOrigin(key);setPage(0)}}
            className={cn("inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium max-sm:px-2 max-sm:text-xs",origin===key?"bg-background shadow-sm":"text-muted-foreground hover:text-foreground")}>
            {key==="google" && <CalendarBrand provider="google" className="size-4"/>}
            {key==="all"?tr("Tutte"):key==="crm"?tr("Gestionale"):tr("Google Calendar")}
          </button>
        ))}
      </div>
      <Button type="button" variant={unlinked ? "secondary" : "outline"} aria-pressed={unlinked}
        onClick={() => { setUnlinked(!unlinked); setPage(0); }}>{tr("Senza cliente")}</Button>
      <span className="text-xs text-muted-foreground" aria-live="polite">{tr("Risultati")} · {filtered.length}</span>
      <div className="relative w-full max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder={tr("Titolo, cliente, venditore o indirizzo…")}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(0); }}
          className="pl-9"
        />
      </div>

      </div>
      {/* Telefono: righe (titolo, cliente · giorno e ora, stato); la tabella a 7 colonne al computer. */}
      <div className="divide-y divide-border overflow-hidden rounded-lg border sm:hidden">
        {paged.length === 0 ? (
          <p className="px-3 py-4 text-center text-[13px] text-muted-foreground">
            {search.trim()
              ? tr("Nessun risultato")
              : subTab === "followup"
              ? tr("Nessun appuntamento da seguire")
              : subTab === "annullato"
              ? tr("Nessun appuntamento annullato")
              : subTab === "prossimo"
              ? tr("Nessun appuntamento imminente")
              : tr("Nessun appuntamento")}
          </p>
        ) : (
          paged.map((apt) => {
            const stato = MARKETING_APPOINTMENT_STATUS_OPTIONS.find((o) => o.value === apt.status);
            return (
              <RigaMobile
                key={apt.id}
                onClick={() => onClickAppointment(apt)}
                titolo={apt.title || apt.contact_name || tr("Appuntamento")}
                sottotitolo={[
                  originLabel(apt),
                  apt.contact_name && apt.contact_name !== apt.title ? apt.contact_name : null,
                  `${format(parseISO(apt.appointment_date), "d MMM", { locale: dateFnsCampo() })}${apt.appointment_time ? ` ${apt.appointment_time.slice(0, 5)}` : ""}`,
                  apt.assigned_name ?? tr("non assegnato"),
                ].filter(Boolean).join(" · ")}
                stato={stato ? <Badge variant={stato.variant} className="text-[10px]">{tr(stato.label)}</Badge> : undefined}
              />
            );
          })
        )}
      </div>

      {/* Table */}
      <div className="border rounded-lg max-sm:hidden">
        <Table className="min-w-max whitespace-nowrap [&_td]:py-2">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">#</TableHead>
              <TableHead>{sortable("title",tr("Titolo"))}</TableHead>
              <TableHead>{tr("Origine")}</TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1">
                  <User className="h-3 w-3 text-muted-foreground" />
                  {sortable("contact_name",tr("Cliente"))}
                </span>
              </TableHead>
              <TableHead>{sortable("status",tr("Stato"))}</TableHead>
              <TableHead>{sortable("appointment_date",tr("Data / Ora"))}</TableHead>
              <TableHead>{sortable("calendar_name",tr("Calendario"))}</TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1">
                  <UserCircle2 className="h-3 w-3 text-primary" />
                  {sortable("assigned_name",tr("Venditore assegnato"))}
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-12">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    {search.trim() ? (
                      <Search className="h-10 w-10 opacity-40" />
                    ) : subTab === "annullato" ? (
                      <CalendarX className="h-10 w-10 opacity-40" />
                    ) : (
                      <Inbox className="h-10 w-10 opacity-40" />
                    )}
                    <p className="font-medium text-foreground">
                      {search.trim()
                        ? tr("Nessun risultato")
                        : subTab === "followup"
                        ? tr("Nessun appuntamento da seguire")
                        : subTab === "annullato"
                        ? tr("Nessun appuntamento annullato")
                        : subTab === "prossimo"
                        ? tr("Nessun appuntamento imminente")
                        : tr("Nessun appuntamento")}
                    </p>
                    <p className="text-xs">
                      {search.trim()
                        ? tr("Prova con un altro termine di ricerca")
                        : tr("Crea un nuovo appuntamento dal calendario")}
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              paged.map((apt, idx) => (
                <TableRow
                  key={apt.id}
                  className={cn(
                    "cursor-pointer transition-colors",
                    idx % 2 === 1 ? "bg-muted/30 hover:bg-muted/60" : "hover:bg-muted/40"
                  )}
                  onClick={() => onClickAppointment(apt)}
                >
                  <TableCell className="text-muted-foreground text-xs">
                    {page * rowsPerPage + idx + 1}
                  </TableCell>
                  <TableCell className="font-medium"><span className="block max-w-[22rem] truncate" title={apt.title}>{apt.title}</span></TableCell>
                  <TableCell><span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">{apt.calendarOrigin==="google" && <CalendarBrand provider="google" className="size-4"/>}{originLabel(apt)}</span></TableCell>
                  <TableCell className="text-sm">
                    {apt.contact_name ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                          {apt.contact_name.charAt(0).toUpperCase()}
                        </span>
                        {apt.contact_name}
                      </span>
                    ) : (
                      !readOnly && !apt.contact_id && !apt.is_blocked_slot ?
                        <button type="button" className="text-xs text-primary hover:underline"
                          onClick={e => { e.stopPropagation(); onClickAppointment(apt); }}>{tr("Associa cliente")}</button>
                        : <span className="text-muted-foreground/60">—</span>
                    )}
                  </TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Select
                      disabled={readOnly}
                      value={apt.status}
                      onValueChange={(v) => handleStatusChange(apt.id, v)}
                    >
                      <SelectTrigger className="h-7 text-xs w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MARKETING_APPOINTMENT_STATUS_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            <Badge variant={option.variant} className="text-[10px]">
                              {tr(option.label)}
                            </Badge>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {format(parseISO(apt.appointment_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}
                    {apt.appointment_time && (
                      <span className="text-muted-foreground ml-1">
                        {apt.appointment_time.slice(0, 5)}{apt.appointment_end_time && "–" + apt.appointment_end_time.slice(0, 5)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{apt.calendar_name || "—"}</TableCell>
                  <TableCell className="text-sm">
                    {apt.assigned_name ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-primary/15 text-primary text-[10px] font-semibold">
                          {apt.assigned_name.charAt(0).toUpperCase()}
                        </span>
                        {apt.assigned_name}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/60 italic text-xs">{tr("non assegnato")}</span>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {filtered.length > 0 && (
        <div className={cn("flex items-center justify-between text-sm text-muted-foreground max-sm:justify-center max-sm:text-xs", totalPages <= 1 && "max-sm:hidden")}>
          <span className="max-sm:hidden">{tr("Mostra da {da} a {a} di {n} risultati", { da: page * rowsPerPage + 1, a: Math.min((page + 1) * rowsPerPage, filtered.length), n: filtered.length })}</span>
          <div className="flex items-center gap-2">
            <Select
              value={String(rowsPerPage)}
              onValueChange={(v) => { setRowsPerPage(Number(v)); setPage(0); }}
            >
              <SelectTrigger className="h-8 w-20 text-xs max-sm:hidden">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROWS_OPTIONS.map((n) => (
                  <SelectItem key={n} value={String(n)}>{tr("{n} righe", { n })}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-xs">
              {page + 1} / {totalPages || 1}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages - 1}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
