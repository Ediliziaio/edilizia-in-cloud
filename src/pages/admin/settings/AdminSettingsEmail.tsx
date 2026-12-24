/**
 * AdminSettingsEmail — la pagina Email della piattaforma, con UN solo livello di schede.
 *
 * Prima c'erano schede dentro schede (la «Configurazione» ne aveva altre sei, con nomi
 * inglesi: Delivery Log, Outbox, Rate Limits…) e «Mittente e aspetto» e «Dominio» stavano
 * in due pagine a parte. Ora è tutto qui, una scheda per argomento (30/10/2026).
 *
 * Le schede più usate stanno sulla barra, le altre dietro «Altro» (dal 24/12/2026, come nell'area azienda).
 *
 * La scheda sta nell'URL: ?scheda=<id> (replace, niente cronologia sporca). I vecchi
 * ?tab= (settings, templates, …) vengono tradotti nella scheda nuova.
 * Ogni scheda si monta alla prima visita e poi resta montata ma nascosta: cambiare
 * scheda non perde filtri o modifiche non salvate.
 */
import { lazy, Suspense, useState, type ComponentType, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Mail,
  Settings,
  Send,
  BarChart3,
  Ban,
  Gauge,
  FileText,
  PenLine,
  Variable,
  Palette,
  AtSign,
  ScrollText,
  Inbox,
  ShieldCheck,
  Euro,
  type LucideIcon,
} from "lucide-react";

import { AspettoImpostazioni } from "@/components/admin/settings/AspettoImpostazioni";
import { SchedaAperta } from "@/components/admin/settings/SchedaAperta";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Skeleton } from "@/components/ui/skeleton";

import { EmailTestPanel } from "@/components/admin/settings/EmailTestPanel";

// I pannelli pesanti si scaricano solo quando si apre la loro scheda.
const lazyNamed = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, key: K) =>
  lazy(() => loader().then((m) => ({ default: m[key] })));

const EmailWebhookConfig = lazyNamed(() => import("@/components/admin/settings/email/EmailWebhookConfig"), "EmailWebhookConfig");
const EmailProviderConfig = lazy(() =>
  import("@/components/admin/settings/email/EmailProviderConfig").then((m) => ({ default: m.EmailProviderConfig })),
);
const EmailPricingConfig = lazyNamed(() => import("@/components/admin/settings/email/EmailPricingConfig"), "EmailPricingConfig");
const WhatsAppPricingConfig = lazyNamed(() => import("@/components/admin/settings/email/WhatsAppPricingConfig"), "WhatsAppPricingConfig");
const EmailDashboard = lazyNamed(() => import("@/components/admin/settings/email/EmailDashboard"), "EmailDashboard");
const EmailDeliveryLog = lazyNamed(() => import("@/components/admin/settings/email/EmailDeliveryLog"), "EmailDeliveryLog");
const EmailOutboxPanel = lazyNamed(() => import("@/components/admin/settings/email/EmailOutboxPanel"), "EmailOutboxPanel");
const EmailDeliverabilityDashboard = lazyNamed(() => import("@/components/admin/settings/EmailDeliverabilityDashboard"), "EmailDeliverabilityDashboard");
const EmailSuppressionsTable = lazyNamed(() => import("@/components/admin/settings/EmailSuppressionsTable"), "EmailSuppressionsTable");
const EmailRateLimitsPanel = lazyNamed(() => import("@/components/admin/settings/EmailRateLimitsPanel"), "EmailRateLimitsPanel");
const EmailTemplatesPanel = lazyNamed(() => import("@/components/admin/settings/EmailTemplatesPanel"), "EmailTemplatesPanel");
const PlatformEmailSignaturePanel = lazyNamed(() => import("@/components/admin/settings/PlatformEmailSignaturePanel"), "PlatformEmailSignaturePanel");
const PlatformCustomFieldsPanel = lazyNamed(() => import("@/components/admin/settings/PlatformCustomFieldsPanel"), "PlatformCustomFieldsPanel");
const AdminSettingsEmailPreferences = lazy(() => import("./AdminSettingsEmailPreferences"));
const AdminSettingsEmailDomain = lazy(() => import("./AdminSettingsEmailDomain"));

const BASE = "/admin/impostazioni/email";

type SchedaEmail =
  | "provider"
  | "mittente"
  | "dominio"
  | "modelli"
  | "campi"
  | "firma"
  | "andamento"
  | "invii"
  | "coda"
  | "consegna"
  | "bloccati"
  | "limiti"
  | "prezzi"
  | "prova";

interface SchedaDef {
  id: SchedaEmail;
  label: string;
  description: string;
  icon: LucideIcon;
  skeletonHeight: string;
}

const SCHEDE_EMAIL: readonly SchedaDef[] = [
  { id: "provider", label: "Provider", description: "Servizi di invio (campagne e messaggi di servizio) e ritorni degli esiti", icon: Settings, skeletonHeight: "h-[400px]" },
  { id: "mittente", label: "Mittente e aspetto", description: "Nome del mittente, risposte, logo e colori delle email della piattaforma", icon: Palette, skeletonHeight: "h-[600px]" },
  { id: "dominio", label: "Dominio", description: "Il dominio da cui partono le email della piattaforma e le sue righe DNS", icon: AtSign, skeletonHeight: "h-[600px]" },
  { id: "modelli", label: "Modelli", description: "Testi delle email di servizio e di marketing", icon: FileText, skeletonHeight: "h-[500px]" },
  { id: "campi", label: "Campi nei modelli", description: "Le variabili che si possono usare nei modelli", icon: Variable, skeletonHeight: "h-[500px]" },
  { id: "firma", label: "Firma", description: "Firma della piattaforma in fondo alle email", icon: PenLine, skeletonHeight: "h-[400px]" },
  { id: "andamento", label: "Andamento", description: "Quante email partono, arrivano e tornano indietro", icon: BarChart3, skeletonHeight: "h-[400px]" },
  { id: "invii", label: "Invii", description: "Ogni email spedita, con esito ed errore", icon: ScrollText, skeletonHeight: "h-[400px]" },
  { id: "coda", label: "Coda", description: "Email in attesa di partire o da ritentare", icon: Inbox, skeletonHeight: "h-[400px]" },
  { id: "consegna", label: "Consegna e DNS", description: "Rimbalzi, segnalazioni di spam e stato DNS per azienda", icon: ShieldCheck, skeletonHeight: "h-[400px]" },
  { id: "bloccati", label: "Indirizzi bloccati", description: "Chi si è disiscritto o non riceve più email", icon: Ban, skeletonHeight: "h-[400px]" },
  { id: "limiti", label: "Limiti", description: "Quante email al minuto e al giorno può spedire ogni servizio", icon: Gauge, skeletonHeight: "h-[300px]" },
  { id: "prezzi", label: "Prezzi e margini", description: "Quanto costano e quanto facciamo pagare email e messaggi WhatsApp", icon: Euro, skeletonHeight: "h-[400px]" },
  { id: "prova", label: "Invio di prova", description: "Manda un'email di prova al volo", icon: Send, skeletonHeight: "h-[300px]" },
] as const;

/** Sulla barra; le altre stanno nel menu «Altro», a gruppi. */
const SULLA_BARRA: readonly SchedaEmail[] = ["provider", "mittente", "dominio", "modelli", "andamento", "invii", "coda", "consegna"];
const NEL_MENU: readonly { titolo: string; voci: readonly SchedaEmail[] }[] = [
  { titolo: "Contenuti", voci: ["campi", "firma"] },
  { titolo: "Regole", voci: ["bloccati", "limiti", "prezzi"] },
  { titolo: "Verifica", voci: ["prova"] },
];
const scheda = (id: SchedaEmail) => SCHEDE_EMAIL.find((t) => t.id === id)!;

/** Le schede fatte di campi da compilare: prendono le misure delle impostazioni dell'area azienda. */
const MODULI = new Set<SchedaEmail>(["provider", "mittente", "dominio", "modelli", "firma", "prova"]);

const SCHEDE_VALIDE = new Set<SchedaEmail>(SCHEDE_EMAIL.map((t) => t.id));
const SCHEDA_PREDEFINITA: SchedaEmail = "provider";

/** I vecchi ?tab= dei link già in giro, tradotti nella scheda nuova. */
const DA_VECCHIO_TAB: Record<string, SchedaEmail> = {
  settings: "provider",
  templates: "modelli",
  "custom-fields": "campi",
  signature: "firma",
  deliverability: "consegna",
  suppressions: "bloccati",
  "rate-limits": "limiti",
  test: "prova",
};

function schedaEmailDaParametri(params: URLSearchParams): SchedaEmail {
  const scheda = params.get("scheda");
  if (scheda && SCHEDE_VALIDE.has(scheda as SchedaEmail)) return scheda as SchedaEmail;
  const vecchio = params.get("tab");
  if (vecchio && DA_VECCHIO_TAB[vecchio]) return DA_VECCHIO_TAB[vecchio];
  return SCHEDA_PREDEFINITA;
}

const FAILED_STATUSES = ["failed", "bounced", "error"];

/**
 * Stato reale del sistema email nelle ultime 24h (email_delivery_log).
 * Prima il badge "Sistema operativo" era hardcoded sempre-verde: mentiva
 * anche a provider giù. null = dato non disponibile (RLS/errore) → nascondi.
 */
function useEmailSystemHealth() {
  return useQuery({
    queryKey: ["admin-email-system-health-24h"],
    staleTime: 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const [totalRes, failedRes] = await Promise.all([
        supabase
          .from("email_delivery_log")
          .select("id", { count: "exact", head: true })
          .gte("sent_at", since),
        supabase
          .from("email_delivery_log")
          .select("id", { count: "exact", head: true })
          .gte("sent_at", since)
          .in("status", FAILED_STATUSES),
      ]);
      if (totalRes.error || failedRes.error) throw totalRes.error ?? failedRes.error;
      return { total: totalRes.count ?? 0, failed: failedRes.count ?? 0 };
    },
  });
}

function StatoSistema() {
  const health = useEmailSystemHealth();

  // Dato non disponibile (loading/RLS/errore): meglio niente che uno stato finto.
  if (!health.data) return null;

  const { total, failed } = health.data;
  const failRate = total > 0 ? failed / total : 0;
  const degraded = failed > 0 && (failRate >= 0.05 || failed >= 10);
  const titolo = `${total.toLocaleString("it-IT")} email nelle ultime 24 ore, ${failed} fallite`;

  return degraded
    ? <span className="text-xs font-medium text-orange-700 dark:text-orange-300" title={titolo}>{failed.toLocaleString("it-IT")} errori 24h</span>
    : <span className="text-xs text-muted-foreground" title={titolo}>Sistema operativo</span>;
}

export default function AdminSettingsEmail() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = schedaEmailDaParametri(searchParams);

  const [visitedTabs, setVisitedTabs] = useState<Set<SchedaEmail>>(() => new Set<SchedaEmail>([activeTab]));

  // La scheda può cambiare anche senza passare da handleTabChange (link, avanti/indietro):
  // va segnata come visitata anche lì, altrimenti il pannello resta vuoto.
  if (!visitedTabs.has(activeTab)) {
    const merged = new Set(visitedTabs);
    merged.add(activeTab);
    setVisitedTabs(merged);
  }

  const handleTabChange = (next: SchedaEmail) => {
    setSearchParams(
      (prev) => {
        const sp = new URLSearchParams(prev);
        sp.delete("tab");
        if (next === SCHEDA_PREDEFINITA) sp.delete("scheda");
        else sp.set("scheda", next);
        return sp;
      },
      { replace: true },
    );
  };

  const pannello = (id: SchedaEmail, contenuto: ReactNode) => {
    if (!visitedTabs.has(id)) return null;
    return (
      <div key={id} hidden={activeTab !== id} className="space-y-3">
        <SchedaAperta aperta={activeTab === id}>
          <Suspense fallback={<Skeleton className={scheda(id).skeletonHeight} />}>
            {MODULI.has(id) ? <AspettoImpostazioni>{contenuto}</AspettoImpostazioni> : contenuto}
          </Suspense>
        </SchedaAperta>
      </div>
    );
  };

  return (
    <PaginaAzienda titolo="Email" icona={Mail} azioni={<StatoSistema />}
      schede={{
        label: "Sezioni email",
        voci: SULLA_BARRA.map((id) => ({ ...scheda(id), title: scheda(id).description })),
        scelta: activeTab,
        onCambia: (id) => handleTabChange(id as SchedaEmail),
        fitta: true,
        menu: {
          etichetta: "Altro",
          gruppi: NEL_MENU.map(({ titolo, voci }) => ({ titolo, voci: voci.map((id) => ({ id, label: scheda(id).label })) })),
          onCambia: (id) => handleTabChange(id as SchedaEmail),
        },
      }}>
      {pannello(
        "provider",
        <>
          <EmailWebhookConfig />
          <div className="grid grid-cols-1 items-start gap-3 2xl:grid-cols-2">
            <EmailProviderConfig stream="marketing" />
            <EmailProviderConfig stream="transactional" />
          </div>
        </>,
      )}
      {pannello("mittente", <AdminSettingsEmailPreferences linkDominio={`${BASE}?scheda=dominio`} />)}
      {pannello("dominio", <AdminSettingsEmailDomain linkPreferenze={`${BASE}?scheda=mittente`} />)}
      {pannello("modelli", <EmailTemplatesPanel />)}
      {pannello("campi", <PlatformCustomFieldsPanel />)}
      {pannello("firma", <PlatformEmailSignaturePanel />)}
      {pannello("andamento", <EmailDashboard />)}
      {pannello("invii", <EmailDeliveryLog />)}
      {pannello("coda", <EmailOutboxPanel />)}
      {pannello("consegna", <EmailDeliverabilityDashboard />)}
      {pannello("bloccati", <EmailSuppressionsTable />)}
      {pannello("limiti", <EmailRateLimitsPanel />)}
      {pannello(
        "prezzi",
        <>
          <EmailPricingConfig />
          <WhatsAppPricingConfig />
        </>,
      )}
      {pannello("prova", <EmailTestPanel />)}
    </PaginaAzienda>
  );
}
