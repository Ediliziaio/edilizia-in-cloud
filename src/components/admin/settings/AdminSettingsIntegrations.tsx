/**
 * Integrazioni del superadmin.
 *
 * Dal 22/12/2026 è la pagina dell'azienda (SettingsIntegrations.tsx) con le integrazioni della piattaforma: stesso
 * riquadro «Da sistemare» in cima, solo se serve; stessa griglia con una scheda per integrazione; i pannelli nel popup
 * della loro scheda. Prima erano tre sezioni aperte una sotto l'altra.
 *
 * Si guarda sempre il CRM della piattaforma, mai l'azienda in cui si sta lavorando: ci pensa PlatformCompanyProvider,
 * montato dalla pagina.
 */
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bot, PauseCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { COLONNE_STATO_WHATSAPP, statoWhatsAppDaiNumeri, type NumeroPerStato } from "@/lib/impostazioni/statoWhatsAppIntegrazione";
import IntegrationsGrid, { type IntegrationStatusMap, type PopupAperto } from "@/components/integrations/IntegrationsGrid";
import { IntegrazioniDaSistemare, type VoceDaSistemare } from "@/components/integrations/IntegrazioniDaSistemare";
import { CalendariPopup, CaselleEmailPopup } from "@/components/integrations/PopupIntegrazioniTeam";
import { calendarioDaRicollegare, useCalendariDelTeam } from "@/components/integrations/CompanyCalendarsOverview";
import { casellaDaRicollegare, useCaselleDelTeam } from "@/components/integrations/CompanyEmailsOverview";
import { useAutenticazioneDomini } from "@/components/integrations/EmailDomainAuthPanel";
import { useAzioniInAttesa } from "@/components/integrations/ApprovazioniAgente";
import { usePausaCollegamenti } from "@/components/integrations/PausaCollegamentiAi";
import { CalendariLogo, CartaLogo, EmailLogo, GoogleLogo, MetaAssetLogo, WhatsAppLogo } from "@/components/integrations/brand-logos";
import { useModuliLeadMeta } from "@/hooks/useModuliLeadMeta";
import { useSitiGoogleMetriche } from "@/hooks/useSitiGoogleMetriche";
import type { MetaWizardStep } from "@/types/integrations";
import { ChatGptAdminPopup, ClaudeAdminPopup, statoAssistentePiattaforma, useCollegamentiAi } from "./AdminAssistentiAi";
import AdminMetaLeadsCard, { DialoghiMetaPiattaforma, useIntegrazioneMetaPiattaforma } from "./AdminMetaLeadsCard";
import { statoContiAziende, statoServizio, useContiAziende, useControlliServizi } from "./useServiziPiattaforma";
import { GoogleMapsControlloPopup, StripeControlloPopup } from "./ControlloServizioPopup";
import { INTEGRAZIONI_ADMIN } from "./catalogoIntegrazioniAdmin";

const POPUP = {
  claude: ClaudeAdminPopup,
  chatgpt: ChatGptAdminPopup,
  email: CaselleEmailPopup,
  calendari: CalendariPopup,
  meta: AdminMetaLeadsCard,
  stripe: StripeControlloPopup,
  "google-maps": GoogleMapsControlloPopup,
};

const VERIFICA = { status: "checking" as const };
const NON_VERIFICABILE = { status: "unknown" as const, detail: "La lettura non è riuscita" };
const conta = (n: number, uno: string, tanti: string) => `${n} ${n === 1 ? uno : tanti}`;

interface NumeroTelefono { id: string; stato: string; display_name: string | null; numero: string | null }

function useNumeriWhatsApp() {
  return useQuery({
    queryKey: ["whatsapp-config-status", PLATFORM_ADMIN_COMPANY_ID],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_whatsapp_numbers")
        .select(COLONNE_STATO_WHATSAPP)
        .eq("company_id", PLATFORM_ADMIN_COMPANY_ID)
        .is("deleted_at", null);
      if (error) throw error;
      return (data ?? []) as NumeroPerStato[];
    },
  });
}

function useNumeriTelefono() {
  return useQuery({
    queryKey: ["openwa", "numeri-stato"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("openwa_numbers")
        .select("id, stato, display_name, numero")
        .is("deleted_at", null);
      if (error) throw error;
      return (data ?? []) as NumeroTelefono[];
    },
  });
}

export default function AdminSettingsIntegrations() {
  const navigate = useNavigate();
  // ?apri=meta: ci arriva il vecchio indirizzo «Moduli lead Meta».
  const [parametri, setParametri] = useSearchParams();
  const daIndirizzo = parametri.get("apri");
  const [popupScelto, setPopupScelto] = useState<PopupAperto>(null);
  const metaQ = useIntegrazioneMetaPiattaforma();
  const meta = metaQ.data ?? null;
  // Facebook mai collegato: il popup della scheda avrebbe solo un pulsante che ne apre un altro uguale. Si va dritti
  // al collegamento guidato, come nella pagina dell'azienda.
  const metaDaCollegare = !metaQ.isLoading && !metaQ.isError && (!meta || meta.status === "disconnected");
  const richiesto = popupScelto ?? (daIndirizzo && daIndirizzo in POPUP ? { id: daIndirizzo } : null);
  const collegaMeta = richiesto?.id === "meta" && metaDaCollegare;
  const popup = collegaMeta ? null : richiesto;
  const setPopup = (nuovo: PopupAperto) => {
    setPopupScelto(nuovo);
    if (daIndirizzo) {
      const resto = new URLSearchParams(parametri);
      resto.delete("apri");
      setParametri(resto, { replace: true });
    }
  };

  // «Riprova»: rilegge tutto quello che non si è potuto leggere.
  const qc = useQueryClient();
  const riprova = async () => {
    const fallite = { type: "active" as const, predicate: (q: { state: { status: string } }) => q.state.status === "error" };
    await qc.refetchQueries(fallite);
    if (qc.getQueryCache().findAll(fallite).length > 0) toast.error("Ancora non raggiungibile, riprova tra poco");
  };

  const [passoMeta, setPassoMeta] = useState<MetaWizardStep | null>(null);
  const [disconnettiMeta, setDisconnettiMeta] = useState(false);
  const [problemiMeta, setProblemiMeta] = useState(false);
  const cambiaPassoMeta = (passo: MetaWizardStep | null) => {
    if (passo === null) {
      setDisconnettiMeta(false);
      if (collegaMeta) setPopup(null);
    }
    setPassoMeta(passo);
  };

  const ai = useCollegamentiAi();
  const azioni = useAzioniInAttesa(null, "piattaforma");
  const pausa = usePausaCollegamenti(null, "piattaforma");
  const inPausa = pausa.data ?? false;
  const caselle = useCaselleDelTeam();
  const domini = useAutenticazioneDomini(caselle.righe.length > 0);
  const calendari = useCalendariDelTeam();
  const whatsapp = useNumeriWhatsApp();
  const telefoni = useNumeriTelefono();
  const moduli = useModuliLeadMeta(PLATFORM_ADMIN_COMPANY_ID, meta?.id);
  const siti = useSitiGoogleMetriche(28);
  const controlli = useControlliServizi();
  const conti = useContiAziende();

  // ── Stato di ogni scheda ──────────────────────────────────────────────────
  const statuses: IntegrationStatusMap = {};

  for (const id of ["claude", "chatgpt"] as const) {
    const stato = statoAssistentePiattaforma(id, ai.data ?? []);
    statuses[id] = ai.isError
      ? NON_VERIFICABILE
      : ai.isLoading
        ? VERIFICA
        : inPausa && stato.status !== "disconnected"
          ? { status: "warning", detail: "In pausa" }
          : stato;
  }

  const caselleGuaste = caselle.righe.filter((r) => casellaDaRicollegare(r.status));
  const caselleAttive = caselle.righe.filter((r) => r.status === "active" || r.status === "connected").length;
  const problemiEmail = caselleGuaste.length + domini.daSistemare.length;
  const notaEmail = caselleGuaste.length > 0
    ? ` · ${caselleGuaste.length} da ricollegare`
    : domini.daSistemare.length > 0 ? " · dominio da sistemare" : "";
  statuses.email = caselle.isError
    ? NON_VERIFICABILE
    : caselle.isLoading
      ? VERIFICA
      : {
          status: problemiEmail > 0 ? (caselleAttive > 0 ? "warning" : "error") : caselleAttive > 0 ? "connected" : "disconnected",
          detail: caselle.righe.length > 0 ? `${conta(caselle.righe.length, "casella", "caselle")}${notaEmail}` : null,
        };

  const calendariGuasti = calendari.righe.filter((r) => calendarioDaRicollegare(r.status));
  const calendariAttivi = calendari.righe.filter((r) => r.status === "connected").length;
  statuses.calendari = calendari.isError
    ? NON_VERIFICABILE
    : calendari.isLoading
      ? VERIFICA
      : {
          status: calendariGuasti.length > 0 ? (calendariAttivi > 0 ? "warning" : "error") : calendariAttivi > 0 ? "connected" : "disconnected",
          detail: calendari.righe.length > 0
            ? `${conta(calendariAttivi, "attivo", "attivi")}${calendariGuasti.length > 0 ? ` · ${calendariGuasti.length} da ricollegare` : ""}`
            : null,
        };

  statuses.whatsapp = whatsapp.isError ? NON_VERIFICABILE : whatsapp.isLoading ? VERIFICA : statoWhatsAppDaiNumeri(whatsapp.data ?? []);

  const numeri = telefoni.data ?? [];
  const numeriCollegati = numeri.filter((n) => n.stato === "connected").length;
  const numeriFermi = numeri.filter((n) => n.stato === "disconnected" || n.stato === "banned");
  statuses["whatsapp-telefono"] = telefoni.isError
    ? NON_VERIFICABILE
    : telefoni.isLoading
      ? VERIFICA
      : {
          status: numeri.length === 0
            ? "disconnected"
            : numeriFermi.length > 0
              ? (numeriCollegati > 0 ? "warning" : "error")
              : numeriCollegati > 0 ? "connected" : "pending",
          detail: numeri.length > 0 ? `${numeriCollegati} di ${conta(numeri.length, "numero collegato", "numeri collegati")}` : null,
        };

  const moduliAttivi = moduli.forms.filter((f) => f.status === "active").length;
  const contattiSettimana = moduli.webhookHealth?.recentCount;
  statuses.meta = metaQ.isError
    ? NON_VERIFICABILE
    : metaQ.isLoading
      ? VERIFICA
      : {
          status: meta?.status === "connected" ? "connected" : meta?.status === "error" || meta?.status === "token_expired" ? "error" : "disconnected",
          detail: meta?.status === "connected"
            ? `${moduli.formsError ? "Moduli non leggibili" : moduli.isLoading ? "Leggo i moduli" : conta(moduliAttivi, "modulo attivo", "moduli attivi")}${contattiSettimana === undefined ? "" : ` · ${conta(contattiSettimana, "contatto", "contatti")} in 7 giorni`}`
            : null,
          daRicollegare: meta?.status === "token_expired",
        };

  // Contano solo i siti con un ID Google: senza chiave la raccolta scrive l'errore su tutti, anche su quelli mai collegati.
  const sitiGoogle = (siti.data?.siti ?? []).filter((s) => s.attivo && (s.ga4_property_id || s.gsc_site_url));
  const sitiInErrore = sitiGoogle.filter((s) => s.ultimo_errore);
  statuses["siti-google"] = siti.isError
    ? NON_VERIFICABILE
    : siti.isLoading
      ? VERIFICA
      : sitiGoogle.length === 0
        ? { status: "disconnected", detail: "Nessun sito collegato" }
        : sitiInErrore.length > 0
          ? {
              status: sitiInErrore.length === sitiGoogle.length ? "error" : "warning",
              detail: `${conta(sitiGoogle.length, "sito", "siti")} · ${sitiInErrore.length} con errori`,
            }
          : !siti.data?.chiave_google
            ? { status: "disconnected", detail: "Manca la chiave Google" }
            : { status: siti.data.ultimo_dato ? "connected" : "pending", detail: conta(sitiGoogle.length, "sito", "siti") };

  const statoControllo = (nome: "stripe" | "google_maps") =>
    controlli.isError ? NON_VERIFICABILE : controlli.isLoading ? VERIFICA : statoServizio(nome, controlli.data ?? []);
  statuses.stripe = statoControllo("stripe");
  statuses["google-maps"] = statoControllo("google_maps");
  statuses.banche = conti.isError ? NON_VERIFICABILE : conti.isLoading ? VERIFICA : statoContiAziende(conti.data ?? []);

  // Con Stripe guasto la scheda apre gli ultimi controlli, come la riga in «Da sistemare».
  const stripeGuasto = statuses.stripe.status === "error" || statuses.stripe.status === "warning";
  const schede = stripeGuasto
    ? INTEGRAZIONI_ADMIN.map((s) => (s.id === "stripe" ? { ...s, gestisciMode: "popup" as const } : s))
    : INTEGRAZIONI_ADMIN;

  // ── Da sistemare: un problema per riga, dal più grave ─────────────────────
  const voci: VoceDaSistemare[] = [];
  if (meta?.status === "token_expired") {
    voci.push({
      id: "meta", Logo: MetaAssetLogo, titolo: "Facebook e Instagram",
      messaggio: "Meta ha chiuso il collegamento: i contatti delle inserzioni non arrivano finché non lo ricolleghi.",
      azione: "Ricollega", onAzione: () => setPassoMeta("oauth"),
    });
  } else if (meta?.status === "error") {
    voci.push({
      id: "meta", Logo: MetaAssetLogo, titolo: "Facebook e Instagram",
      messaggio: "Il collegamento non funziona più: i contatti delle inserzioni non arrivano.",
      azione: "Risolvi", onAzione: () => setProblemiMeta(true),
    });
  }
  if (statuses.stripe.status === "error") {
    voci.push({
      id: "stripe", Logo: CartaLogo, titolo: "Stripe",
      messaggio: `${statuses.stripe.detail} da più di un'ora: i pagamenti con carta potrebbero non funzionare.`,
      azione: "Vedi", onAzione: () => setPopup({ id: "stripe" }),
    });
  }
  const inAttesa = (azioni.data ?? []).filter((a) => a.stato === "in_attesa").length;
  if (inAttesa > 0) {
    voci.push({
      id: "approvazioni", Logo: Bot, titolo: "Assistenti AI",
      messaggio: inAttesa === 1 ? "Un'azione aspetta la tua approvazione." : `${inAttesa} azioni aspettano la tua approvazione.`,
      azione: "Vedi", onAzione: () => setPopup({ id: "claude", scheda: "approvazioni" }),
    });
  }
  if (azioni.isError || pausa.isError) {
    voci.push({
      id: "approvazioni-illeggibili", Logo: Bot, titolo: "Assistenti AI",
      messaggio: "Non riesco a leggere le approvazioni in attesa e la pausa: potrebbe esserci qualcosa da approvare.",
      azione: "Riprova", onAzione: () => void riprova(),
    });
  }
  if (inPausa) {
    voci.push({
      id: "pausa", Logo: PauseCircle, titolo: "Assistenti AI in pausa",
      messaggio: "Claude e ChatGPT non possono leggere né scrivere nell'area superadmin finché non togli la pausa.",
      azione: "Vedi", onAzione: () => setPopup({ id: "claude", scheda: "approvazioni" }),
    });
  }
  if (caselleGuaste.length > 0) {
    voci.push({
      id: "caselle", Logo: EmailLogo, titolo: "Caselle email",
      messaggio: `${caselleGuaste.map((c) => c.email_address).join(", ")}: il collegamento si è interrotto, la posta non arriva più.`,
      azione: "Vedi", onAzione: () => setPopup({ id: "email", scheda: "caselle" }),
    });
  }
  if (calendariGuasti.length > 0) {
    voci.push({
      id: "calendari", Logo: CalendariLogo, titolo: "Calendari",
      messaggio: `${conta(calendariGuasti.length, "calendario", "calendari")} da ricollegare (${[...new Set(calendariGuasti.map((c) => c.nome))].join(", ")}): gli appuntamenti non arrivano.`,
      azione: "Vedi", onAzione: () => setPopup({ id: "calendari" }),
    });
  }
  if (numeriFermi.length > 0) {
    voci.push({
      id: "telefoni", Logo: WhatsAppLogo, titolo: "WhatsApp dal telefono",
      messaggio: `${numeriFermi.map((n) => n.display_name || n.numero || "Un numero").join(", ")}: ${numeriFermi.length === 1 ? "scollegato, non riceve e non invia" : "scollegati, non ricevono e non inviano"} messaggi.`,
      azione: "Apri", onAzione: () => navigate("/admin/marketing/whatsapp-locale/numeri"),
    });
  }
  if (domini.daSistemare.length > 0) {
    voci.push({
      id: "domini", Logo: EmailLogo, titolo: "Dominio delle email",
      messaggio: `${domini.daSistemare.map((d) => d.dominio).join(", ")}: mancano record DNS (SPF, DKIM o DMARC), le email rischiano di finire in spam.`,
      azione: "Vedi i record", onAzione: () => setPopup({ id: "email", scheda: "dominio" }),
    });
  }
  if (sitiInErrore.length > 0) {
    voci.push({
      id: "siti", Logo: GoogleLogo, titolo: "Analytics e Search Console",
      messaggio: `${sitiInErrore.slice(0, 3).map((s) => s.nome).join(", ")}${sitiInErrore.length > 3 ? ` e altri ${sitiInErrore.length - 3}` : ""}: l'ultimo aggiornamento da Google non è riuscito.`,
      azione: "Apri", onAzione: () => navigate("/admin/siti"),
    });
  }

  return (
    <div className="space-y-5">
      <IntegrazioniDaSistemare voci={voci} />
      <IntegrationsGrid
        items={schede}
        statuses={statuses}
        canManage
        popupRegistry={POPUP}
        onDisconnect={(item) => {
          if (item.id !== "meta") return;
          setDisconnettiMeta(true);
          setPassoMeta("pages");
        }}
        onTroubleshoot={(item) => { if (item.id === "meta") setProblemiMeta(true); }}
        onRiprova={() => void riprova()}
        onRicollega={(item) => { if (item.id === "meta") setPassoMeta("oauth"); }}
        popup={popup}
        onPopupChange={setPopup}
      />
      <DialoghiMetaPiattaforma
        passo={passoMeta ?? (collegaMeta ? "oauth" : null)}
        setPasso={cambiaPassoMeta}
        problemiAperto={problemiMeta}
        setProblemiAperto={setProblemiMeta}
        integrazione={meta}
        disconnetti={disconnettiMeta}
      />
    </div>
  );
}
