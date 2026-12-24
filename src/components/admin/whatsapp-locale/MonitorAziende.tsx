/** Le sessioni WhatsApp QR Code delle aziende clienti: stato del servizio, limite condiviso, elenco. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Search } from "lucide-react";
import { toast } from "sonner";
import { Avviso, Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { companyWaInvoke, type CompanyWaSession } from "@/hooks/useCompanyWhatsappLocale";

type MonitorData = {
  capacity: { max_sessions: number };
  sessions:
    (CompanyWaSession & { company_id: string; company_name?: string })[];
  access: { company_id: string; enabled: boolean; suspended: boolean }[];
  companies?: { id: string; name: string }[];
  alerts?: {
    alert_key: string;
    company_id: string | null;
    kind: string;
    message: string;
    observed_at: string;
  }[];
  counters?: {
    processed?: number;
    failed?: number;
    queued?: number;
    unknown?: number;
  };
  service?: {
    available: boolean | null;
    checked_at?: string;
    vpn?: { state: "unknown" | "up" | "down"; checked_at?: string };
    resources?:
      | { ram_mb?: number; cpu_percent?: number; disk_free_mb?: number }
      | null;
  };
};
const stateLabels: Record<string, string> = {
  creating: "In preparazione",
  connecting: "In collegamento",
  connected: "Connessa",
  disconnected: "Disconnessa",
  error: "Errore",
  banned: "Account bloccato",
  revoked: "Revocata",
};
const misura = (valore: number | undefined, unita = "") => typeof valore === "number" ? `${valore.toLocaleString("it-IT")}${unita}` : "Non rilevato";
const quando = (iso: string) => new Date(iso).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });

export function CompanyWhatsappLocaleMonitor() {
  const [cap, setCap] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [company, setCompany] = useState("");
  const [state, setState] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const q = useQuery({
    queryKey: ["admin-company-openwa-monitor", company, state, from, to],
    queryFn: () =>
      companyWaInvoke<MonitorData>("admin_monitor", null, {
        ...(company ? { filter_company_id: company } : {}),
        ...(state ? { status: state } : {}),
        ...(from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}),
        ...(to ? { to: new Date(`${to}T23:59:59.999`).toISOString() } : {}),
      }),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  if (q.isError) {
    return <Avviso ruolo="alert">Monitoraggio aziendale non disponibile. Riprova senza modificare le sessioni.</Avviso>;
  }
  const data = q.data;
  const names = new Map((data?.companies ?? []).map((c) => [c.id, c.name]));
  const nomeAzienda = (s: { company_id: string; company_name?: string }) => s.company_name ?? names.get(s.company_id) ?? s.company_id;
  const tutte = data?.sessions ?? [];
  const sessions = tutte.filter((s) => !search || `${nomeAzienda(s)} ${s.phone ?? ""}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const service = data?.service;
  const gateway = service?.available === true ? "Disponibile" : service?.available === false ? "Non disponibile" : "Non rilevato";
  const vpn = service?.vpn?.state === "up" ? "Operativa" : service?.vpn?.state === "down" ? "Interrotta" : "Non rilevata";

  const salvaLimite = async () => {
    const n = Number(cap);
    if (!Number.isInteger(n) || n < 0 || n > 500) {
      toast.error("Usa un valore da 0 a 500.");
      return;
    }
    setBusy(true);
    try {
      await companyWaInvoke("admin_capacity", null, { max_sessions: n });
      await q.refetch();
      setCap(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!!data?.alerts?.length && (
        <Avviso ruolo="alert">
          <p className="font-semibold">Avvisi operativi delle aziende</p>
          {data.alerts.map((a) => (
            <p key={a.alert_key}>{a.company_id ? `${names.get(a.company_id) ?? a.company_id}: ` : ""}{a.message} <span className="text-xs opacity-80">{quando(a.observed_at)}</span></p>
          ))}
        </Avviso>
      )}
      <NumeriPagina
        titolo="Messaggi delle aziende"
        icona={Building2}
        inAttesa={q.isLoading}
        numeri={[
          { nome: "Aziende abilitate", valore: (data?.access ?? []).filter((a) => a.enabled && !a.suspended).length },
          { nome: "Sessioni connesse", valore: tutte.filter((s) => s.state === "connected").length, dettaglio: `su ${tutte.length} riservate` },
          { nome: "Messaggi elaborati", valore: misura(data?.counters?.processed), spiega: "Nel periodo scelto" },
          { nome: "In coda", valore: misura(data?.counters?.queued) },
          { nome: "Falliti", valore: misura(data?.counters?.failed), tono: data?.counters?.failed ? "critico" : undefined },
          { nome: "Esito incerto", valore: misura(data?.counters?.unknown) },
        ]}
      />
      <Riquadro
        titolo="WhatsApp QR Code · aziende"
        icona={Building2}
        tabella
        nota={q.isFetching ? <span role="status">Aggiornamento del monitoraggio…</span> : `${sessions.length} ${sessions.length === 1 ? "sessione" : "sessioni"}`}
        piede="Il limite applicativo non misura la capacità del server. Le metriche assenti sono indicate come non rilevate; aumentare i collegamenti richiede un collaudo dell’infrastruttura."
      >
        <div className="space-y-2 border-b px-3 py-2">
          <dl aria-label="Stato del servizio" className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
            {[
              ["Gateway", gateway, service?.checked_at ? `Verifica: ${quando(service.checked_at)}` : undefined],
              ["VPN", vpn, service?.vpn?.checked_at ? `Verifica: ${quando(service.vpn.checked_at)}` : "La disponibilità del gateway non certifica lo stato della VPN."],
              ["RAM", misura(service?.resources?.ram_mb, " MB")],
              ["CPU", misura(service?.resources?.cpu_percent, "%")],
              ["Disco libero", misura(service?.resources?.disk_free_mb, " MB")],
            ].map(([nome, valore, spiega]) => (
              <div key={nome} className="flex gap-1.5" title={spiega}><dt className="text-muted-foreground">{nome}</dt><dd className="font-medium">{valore}</dd></div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <div className={`${RICERCA_ELENCO} max-sm:basis-full`}>
              <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Cerca azienda o numero" placeholder="Cerca azienda o numero" className="h-8 pl-8 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <TendinaBarra etichetta="Filtra azienda" valore={company} onCambia={setCompany} className="sm:max-w-52">
              <option value="">Tutte le aziende</option>
              {(data?.companies ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </TendinaBarra>
            <TendinaBarra etichetta="Filtra stato" valore={state} onCambia={setState}>
              <option value="">Tutti gli stati</option>
              {Object.entries(stateLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </TendinaBarra>
            <Label className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground max-sm:flex-1">Dal<Input aria-label="Periodo dal" type="date" className="h-8 text-xs" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></Label>
            <Label className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground max-sm:flex-1">al<Input aria-label="Periodo al" type="date" className="h-8 text-xs" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Label>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Label htmlFor="company-openwa-capacity" className="text-xs font-normal text-muted-foreground">Capacità dedicata alle aziende (0 blocca nuovi collegamenti)</Label>
            <Input id="company-openwa-capacity" type="number" min="0" max="500" className="h-8 w-20 text-xs" value={cap ?? data?.capacity?.max_sessions ?? ""} onChange={(e) => setCap(e.target.value)} />
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={busy || cap === null || !data} onClick={() => void salvaLimite()}>Salva limite</Button>
          </div>
        </div>
        {sessions.length > 0 ? (
          <Table>
            <TableHeader className="max-md:sr-only">
              <TableRow><TableHead>Azienda</TableHead><TableHead>Numero</TableHead><TableHead>Stato</TableHead><TableHead>Ultima attività</TableHead><TableHead>Ultimo errore</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((s) => (
                <RigaScheda key={s.id}>
                  <TableCell className="max-w-64 truncate font-medium max-md:col-span-2" title={nomeAzienda(s)}>{nomeAzienda(s)}</TableCell>
                  <Dato nome="Numero" className="tabular-nums">{s.phone ? `+${s.phone}` : "da collegare"}</Dato>
                  <Dato nome="Stato" className={s.state === "error" || s.state === "banned" ? "text-destructive" : undefined}>{stateLabels[s.state] ?? "Stato da verificare"}</Dato>
                  <Dato nome="Ultima attività" className="tabular-nums max-md:col-span-2">{s.last_seen_at ? quando(s.last_seen_at) : "—"}</Dato>
                  <TableCell className={`max-w-72 truncate text-destructive max-md:col-span-2 ${s.last_error ? "" : "max-md:hidden"}`} title={s.last_error ?? undefined}>{s.last_error ?? <span className="text-muted-foreground">—</span>}</TableCell>
                </RigaScheda>
              ))}
            </TableBody>
          </Table>
        ) : data && <p className="px-3 py-4 text-center text-sm text-muted-foreground">Nessuna sessione per i filtri selezionati.</p>}
      </Riquadro>
    </>
  );
}
