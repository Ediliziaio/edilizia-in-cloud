import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { leggiPagine, ricostruisciStorico, type VoceStorico as RapportinoStorico } from "@/lib/manutenzione/storico";
import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft,
  AlertCircle,
  Plus,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  PenTool,
  Flame,
  Snowflake,
  Droplets,
  Zap,
  Sun,
  Wrench,
  Calendar,
  User,
} from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// ─── Types ─────────────────────────────────────────────────────────────────

interface ImpiantoCliente {
  id: string;
  tipo_impianto: string | null;
  marca: string | null;
  modello: string | null;
  matricola: string | null;
  customer_id: string | null;
  customer?: { first_name: string | null; last_name: string | null } | null;
}

// ─── Helpers ───────────────────────────────────────────────────────────────

const TIPO_IMPIANTO_ICONS: Record<string, React.ReactNode> = {
  termico: <Flame className="h-5 w-5 text-orange-500" />,
  riscaldamento: <Flame className="h-5 w-5 text-orange-500" />,
  caldaia: <Flame className="h-5 w-5 text-orange-500" />,
  raffrescamento: <Snowflake className="h-5 w-5 text-blue-500" />,
  climatizzazione: <Snowflake className="h-5 w-5 text-blue-500" />,
  aria_condizionata: <Snowflake className="h-5 w-5 text-blue-500" />,
  idrico: <Droplets className="h-5 w-5 text-cyan-500" />,
  idraulico: <Droplets className="h-5 w-5 text-cyan-500" />,
  elettrico: <Zap className="h-5 w-5 text-yellow-500" />,
  fotovoltaico: <Sun className="h-5 w-5 text-yellow-400" />,
  solare: <Sun className="h-5 w-5 text-yellow-400" />,
};

function getTipoIcon(tipo: string | null): React.ReactNode {
  if (!tipo) return <Wrench className="h-5 w-5 text-gray-400" />;
  const lower = tipo.toLowerCase();
  for (const [key, icon] of Object.entries(TIPO_IMPIANTO_ICONS)) {
    if (lower.includes(key)) return icon;
  }
  return <Wrench className="h-5 w-5 text-gray-400" />;
}

const STATO_CHIUSURA_CONFIG: Record<string, { label: string; className: string }> = {
  risolto: { label: "Risolto", className: "bg-green-100 text-green-700" },
  aperto: { label: "Aperto", className: "bg-blue-100 text-blue-700" },
  in_lavorazione: { label: "In lavorazione", className: "bg-yellow-100 text-yellow-700" },
  completato: { label: "Completato", className: "bg-orange-100 text-orange-700" },
  firmato: { label: "Firmato", className: "bg-green-100 text-green-700" },
};

function getStatoBadge(stato: string | null, t: ReturnType<typeof useT>) {
  const key = stato ?? "aperto";
  const cfg = STATO_CHIUSURA_CONFIG[key] ?? { label: key, className: "bg-gray-100 text-gray-600" };
  return <Badge className={cn("text-xs", cfg.className)}>{t(cfg.label)}</Badge>;
}

// ─── KPI Card ───────────────────────────────────────────────────────────────

function KpiCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card className="flex-1 min-w-0">
      <CardContent className="pt-4 pb-4">
        <p className="text-2xl font-bold text-gray-900 leading-none">{value}</p>
        <p className="text-xs text-gray-500 mt-1">{label}</p>
        {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
      </CardContent>
    </Card>
  );
}

// ─── Timeline item ──────────────────────────────────────────────────────────

function TimelineItem({
  rapportino,
  onFirmaOra,
}: {
  rapportino: RapportinoStorico;
  onFirmaOra?: (ticketId: string) => void;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const fotos: string[] = [
    ...(rapportino.foto_chiusura ?? []),
    ...(rapportino.foto_urls ?? []),
  ].slice(0, 3);

  const oreLavorateDisplay =
    rapportino.ore_lavoro_effettive ?? rapportino.ore_lavoro ?? null;

  const statoDisplay = rapportino.stato_chiusura ?? rapportino.stato ?? null;
  const ticketId = rapportino.ticket_id ?? rapportino.ticket?.id ?? null;
  const isFirmato = !!rapportino.firma_tecnico_url;

  return (
    <>
      {/* Lightbox */}
      {lightboxSrc && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxSrc(null)}
        >
          <img loading="lazy"
            src={lightboxSrc}
            alt={t("Foto ingrandita")}
            className="max-h-[85vh] max-w-full rounded-lg shadow-2xl object-contain"
          />
        </div>
      )}

      <div className="bg-white border rounded-lg p-4 space-y-3">
        {/* Header row */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-gray-800 truncate">
                {rapportino.ticket?.subject ?? t("Intervento")}
              </span>
              {getStatoBadge(statoDisplay, t)}
              {rapportino.id.startsWith("ticket-") && <Badge variant="outline">{t("Senza rapportino")}</Badge>}
              {isFirmato && (
                <Badge className="bg-green-100 text-green-700 text-xs gap-1">
                  <CheckCircle2 className="h-3 w-3" />
                  {t("Firmato")}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-3 mt-1 text-xs text-gray-400">
              <span className="flex items-center gap-1">
                <Calendar className="h-3 w-3" />
                {format(new Date(rapportino.created_at), "dd MMM yyyy", { locale: dateFnsCampo() })}
              </span>
              {oreLavorateDisplay != null && (
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {oreLavorateDisplay}{t("h lavorate")}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onFirmaOra && !isFirmato && ticketId && !rapportino.id.startsWith("ticket-") && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs text-primary border-primary/30"
                onClick={() => onFirmaOra(ticketId)}
              >
                <PenTool className="h-3 w-3" />
                {t("Firma ora")}
              </Button>
            )}
            {(rapportino.note_chiusura || fotos.length > 0) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 text-gray-400"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? t("Comprimi") : t("Espandi")}
              >
                {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </Button>
            )}
          </div>
        </div>

        {/* Expanded content */}
        {expanded && (
          <div className="space-y-3 pt-2 border-t">
            {rapportino.note_chiusura && (
              <div className="bg-gray-50 rounded p-3 text-sm text-gray-700 leading-relaxed">
                <p className="text-xs text-gray-400 font-medium mb-1 uppercase tracking-wide">
                  {t("Note chiusura")}
                </p>
                {rapportino.note_chiusura}
              </div>
            )}
            {fotos.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {fotos.map((url, i) => (
                  <button
                    key={i}
                    type="button"
                    className="h-16 w-16 rounded overflow-hidden border hover:opacity-80 transition-opacity"
                    onClick={() => setLightboxSrc(url)}
                    aria-label={t("Foto {i}", { i: i + 1 })}
                  >
                    <img loading="lazy"
                      src={url}
                      alt={t("Foto {i}", { i: i + 1 })}
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

// ─── Main component ─────────────────────────────────────────────────────────

export default function StoricoImpianto() {
  const tr = useT();
  const telefono = useIsMobile();
  const { effectiveCompany, user, viewAsUserId, role } = useAuth();
  const perm = usePermissions();
  const modifica = perm.canEditTickets && !perm.solaLettura;
  const azienda = effectiveCompany?.id;
  const scope = [azienda, user?.id, viewAsUserId, role, perm.onlyAssignedWork];
  const { impiantoId } = useParams<{ impiantoId: string }>();
  const navigate = useNavigate();

  // ── Query impianto ────────────────────────────────────────────────────────
  const { data: impianto, isLoading: impiantoLoading, isError: impiantoError } = useQuery({
    queryKey: ["impianto-storico-header", impiantoId, ...scope],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("impianti_cliente")
        .select(
          "id, tipo_impianto, marca, modello, matricola, customer_id, customer:profiles!impianti_cliente_customer_id_fkey(first_name, last_name)"
        )
        .eq("company_id", azienda!).eq("id", impiantoId!)
        .single();
      if (error) throw error;
      return data as ImpiantoCliente;
    },
    enabled: !!impiantoId && !!azienda,
  });

  // ── Query rapportini per impianto ─────────────────────────────────────────
  const { data: rapportini = [], isLoading: rapportiniLoading, isError: rapportiniError } = useQuery({
    queryKey: ["storico-rapportini-impianto", impiantoId, ...scope],
    queryFn: async () => {
      const campi = "id,ticket_id,created_at,stato,stato_chiusura,note_chiusura,ore_lavoro,ore_lavoro_effettive,firma_tecnico_url,foto_chiusura,foto_urls";
      const base = () => supabase.from("rapportini_intervento").select(campi).eq("company_id",azienda!).order("id");
      const [tickets, rapporti] = await Promise.all([
        leggiPagine((da,a) => supabase.from("tickets").select("id,subject,status,created_at")
          .eq("company_id",azienda!).eq("impianto_id",impiantoId!).order("id").range(da,a)),
        leggiPagine((da,a) => base().eq("impianto_id",impiantoId!).range(da,a)),
      ]);
      for (let i=0;i<tickets.length;i+=100) {
        const ids = tickets.slice(i,i+100).map(t => t.id);
        rapporti.push(...await leggiPagine((da,a) => base().is("impianto_id",null).in("ticket_id",ids).range(da,a)));
      }
      return ricostruisciStorico(tickets,rapporti as RapportinoStorico[]);
    },
    enabled: !!impiantoId && !!azienda,
  });

  // ── KPI calculation ───────────────────────────────────────────────────────

  const documenti = rapportini.filter(r => !r.id.startsWith("ticket-"));
  const totaleInterventi = new Set(rapportini.map(r => r.ticket_id ?? r.id)).size;
  const oreTotali = rapportini.reduce((acc, r) => {
    return acc + (r.ore_lavoro_effettive ?? r.ore_lavoro ?? 0);
  }, 0);
  const firmati = rapportini.filter((r) => !!r.firma_tecnico_url).length;
  const percentualeFirmati =
    documenti.length > 0 ? Math.round((firmati / documenti.length) * 100) : 0;

  const ultimoIntervento =
    rapportini.length > 0
      ? format(new Date(rapportini[0].created_at), "dd MMM yy", { locale: dateFnsCampo() })
      : "—";

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleFirmaOra = (ticketId: string) => {
    navigate(`/azienda/assistenza/${ticketId}/chiudi`);
  };

  const handleNuovoIntervento = () => {
    navigate(`/azienda/assistenza/nuovo?tipo=intervento&impiantoId=${impiantoId}`);
  };

  // ── Loading state ─────────────────────────────────────────────────────────

  const isLoading = impiantoLoading || rapportiniLoading;

  if (isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-3xl">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="grid grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-40 w-full rounded-lg" />
      </div>
    );
  }

  if (impiantoError) {
    return (
      <div className="p-6 max-w-md mx-auto">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{tr("Errore nel caricamento. Riprova.")}</AlertDescription>
        </Alert>
        <Button variant="outline" className="mt-4" onClick={() => navigate(-1)}>
          {tr("Torna indietro")}
        </Button>
      </div>
    );
  }

  if (!impianto) {
    return (
      <div className="p-6 text-center py-20">
        <AlertCircle className="h-12 w-12 text-gray-300 mx-auto mb-3" />
        <p className="text-gray-500">{tr("Manutenzione non trovata")}</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate(-1)}>
          {tr("Torna indietro")}
        </Button>
      </div>
    );
  }

  const customerName = impianto.customer
    ? [impianto.customer.first_name, impianto.customer.last_name].filter(Boolean).join(" ")
    : null;

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="p-6 space-y-6 max-w-3xl max-md:space-y-3 max-md:p-0">
      {/* Header */}
      {telefono ? <TestataScheda titolo={tr("Storico Interventi")} icona={Wrench} sotto={[impianto.marca, impianto.modello].filter(Boolean).join(" ") || impianto.tipo_impianto || tr("Manutenzione")}
        indietro={{ etichetta: tr("Torna indietro"), onClick: () => navigate(`/azienda/manutenzione/impianto/${impiantoId}`) }} nuovo={{ etichetta: tr("Nuovo intervento"), disabled: !modifica, onClick: handleNuovoIntervento }} /> : <div className="flex items-start gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(`/azienda/manutenzione/impianto/${impiantoId}`)}
          className="mt-0.5 -ml-2"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-foreground">{tr("Storico Interventi")}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {[impianto.marca, impianto.modello].filter(Boolean).join(" ") || impianto.tipo_impianto || tr("Manutenzione")}
          </p>
        </div>
        <Button
          disabled={!modifica} onClick={handleNuovoIntervento}
          size="sm"
          className="gap-2 shrink-0"
        >
          <Plus className="h-4 w-4" />
          {tr("Nuovo intervento")}
        </Button>
      </div>}

      {/* Impianto header card */}
      <Card>
        <CardContent className="pt-5 pb-5">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-xl bg-white border border-gray-100 shadow-sm flex items-center justify-center shrink-0">
              {getTipoIcon(impianto.tipo_impianto)}
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <p className="font-semibold text-gray-900">
                {[impianto.marca, impianto.modello].filter(Boolean).join(" ") || "—"}
              </p>
              {impianto.tipo_impianto && (
                <p className="text-sm text-gray-600 capitalize">{impianto.tipo_impianto}</p>
              )}
              {impianto.matricola && (
                <p className="text-xs text-gray-400">
                  {tr("Matricola:")} <span className="font-mono">{impianto.matricola}</span>
                </p>
              )}
              {customerName && (
                <p className="text-xs text-gray-500 flex items-center gap-1">
                  <User className="h-3 w-3" />
                  {customerName}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* KPI row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KpiCard label={tr("Interventi totali")} value={totaleInterventi} />
        <KpiCard
          label={tr("Ore lavorate")}
          value={oreTotali > 0 ? `${oreTotali.toFixed(1)}h` : "—"}
        />
        <KpiCard
          label={tr("% Firmati")}
          value={documenti.length > 0 ? `${percentualeFirmati}%` : "—"}
          sub={`${firmati} su ${documenti.length} rapportini`}
        />
        <KpiCard label={tr("Ultima attività")} value={ultimoIntervento} />
      </div>

      {/* Timeline */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-800">{tr("Cronologia interventi")}</h2>
          <span className="text-xs text-gray-400">{tr("{totaleInterventi} record", { totaleInterventi: String(rapportini.length) })}</span>
        </div>

        {rapportiniError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{tr("Errore nel caricamento. Riprova.")}</AlertDescription>
          </Alert>
        ) : rapportini.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Wrench className="h-10 w-10 text-gray-200 mx-auto mb-3" />
              <p className="font-medium text-gray-600">{tr("Nessun intervento registrato")}</p>
              <p className="text-sm text-gray-400 mt-1">
                {tr("Crea il primo intervento")}
              </p>
              <Button
                className="mt-4 gap-2"
                disabled={!modifica} onClick={handleNuovoIntervento}
              >
                <Plus className="h-4 w-4" />
                {tr("Nuovo intervento")}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {rapportini.map((r) => (
              <TimelineItem
                key={r.id}
                rapportino={r}
                onFirmaOra={modifica ? handleFirmaOra : undefined}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
