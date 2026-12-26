/**
 * Integrazioni del superadmin.
 *
 * Dal 22/12/2026 è la pagina dell'azienda (SettingsIntegrations.tsx) con le integrazioni della piattaforma: stessa
 * griglia con una scheda per integrazione, i problemi scritti dentro la loro scheda col pulsante che li risolve, i
 * pannelli nel popup. Prima erano tre sezioni aperte una sotto l'altra.
 *
 * Si guarda sempre il CRM della piattaforma, mai l'azienda in cui si sta lavorando: ci pensa PlatformCompanyProvider,
 * montato dalla pagina.
 */
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { COLONNE_STATO_WHATSAPP, statoWhatsAppDaiNumeri, type NumeroPerStato } from "@/lib/impostazioni/statoWhatsAppIntegrazione";
import IntegrationsGrid, { type AvvisoScheda, type IntegrationStatusMap, type PopupAperto } from "@/components/integrations/IntegrationsGrid";
import { CalendariPopup, CaselleEmailPopup } from "@/components/integrations/PopupIntegrazioniTeam";
import { calendarioDaRicollegare, useCalendariDelTeam } from "@/components/integrations/CompanyCalendarsOverview";
import { casellaDaRicollegare, useCaselleDelTeam } from "@/components/integrations/CompanyEmailsOverview";
import { useAutenticazioneDomini } from "@/components/integrations/EmailDomainAuthPanel";
import { useAzioniInAttesa } from "@/components/integrations/ApprovazioniAgente";
import { usePausaCollegamenti } from "@/components/integrations/PausaCollegamentiAi";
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

  // Con Stripe guasto la scheda apre gli ultimi controlli, come il suo avviso.
  const stripeGuasto = statuses.stripe.status === "error" || statuses.stripe.status === "warning";
  const schede = stripeGuasto
    ? INTEGRAZIONI_ADMIN.map((s) => (s.id === "stripe" ? { ...s, gestisciMode: "popup" as const } : s))
    : INTEGRAZIONI_ADMIN;

  // ── Avvisi: cosa non va, scritto nella scheda a cui appartiene ────────────
  const avvisi: AvvisoScheda[] = [];
  if (meta?.status === "token_expired") {
    avvisi.push({
      scheda: "meta",
      messaggio: "Meta ha chiuso il collegamento: i contatti delle inserzioni non arrivano finché non lo ricolleghi.",
      azione: "Ricollega", onAzione: () => setPassoMeta("oauth"),
    });
  } else if (meta?.status === "error") {
    avvisi.push({
      scheda: "meta",
      messaggio: "Il collegamento non funziona più: i contatti delle inserzioni non arrivano.",
      azione: "Risolvi", onAzione: () => setProblemiMeta(true),
    });
  }
  if (statuses.stripe.status === "error") {
    avvisi.push({
      scheda: "stripe",
      messaggio: `${statuses.stripe.detail} da più di un'ora: i pagamenti con carta potrebbero non funzionare.`,
      azione: "Vedi", onAzione: () => setPopup({ id: "stripe" }),
    });
  }
  // Approvazioni e pausa valgono per tutti gli assistenti: si leggono sulla prima scheda, quella di Claude.
  const approvazioni = () => setPopup({ id: "claude", scheda: "approvazioni" });
  const inAttesa = (azioni.data ?? []).filter((a) => a.stato === "in_attesa").length;
  if (inAttesa > 0) {
    avvisi.push({
      scheda: "claude",
      messaggio: inAttesa === 1 ? "Un'azione aspetta la tua approvazione." : `${inAttesa} azioni aspettano la tua approvazione.`,
      azione: "Vedi", onAzione: approvazioni,
    });
  }
  if (inPausa) {
    avvisi.push({
      scheda: "claude",
      messaggio: "Assistenti AI in pausa: Claude e ChatGPT non leggono e non scrivono nell'area superadmin finché non togli la pausa.",
      azione: "Vedi", onAzione: approvazioni,
    });
  }
  if (azioni.isError || pausa.isError) {
    avvisi.push({
      scheda: "claude",
      messaggio: "Non riesco a leggere le approvazioni in attesa e la pausa: potrebbe esserci qualcosa da approvare.",
      azione: "Riprova", onAzione: () => void riprova(),
    });
  }
  if (caselleGuaste.length > 0) {
    avvisi.push({
      scheda: "email",
      messaggio: `${caselleGuaste.map((c) => c.email_address).join(", ")}: il collegamento si è interrotto, la posta non arriva più.`,
      azione: "Vedi", onAzione: () => setPopup({ id: "email", scheda: "caselle" }),
    });
  }
  if (domini.daSistemare.length > 0) {
    avvisi.push({
      scheda: "email",
      messaggio: `${domini.daSistemare.map((d) => d.dominio).join(", ")}: mancano record DNS (SPF, DKIM o DMARC), le email rischiano di finire in spam.`,
      azione: "Vedi i record", onAzione: () => setPopup({ id: "email", scheda: "dominio" }),
    });
  }
  if (calendariGuasti.length > 0) {
    avvisi.push({
      scheda: "calendari",
      messaggio: `${conta(calendariGuasti.length, "calendario", "calendari")} da ricollegare (${[...new Set(calendariGuasti.map((c) => c.nome))].join(", ")}): gli appuntamenti non arrivano.`,
      azione: "Vedi", onAzione: () => setPopup({ id: "calendari" }),
    });
  }
  if (numeriFermi.length > 0) {
    avvisi.push({
      scheda: "whatsapp-telefono",
      messaggio: `${numeriFermi.map((n) => n.display_name || n.numero || "Un numero").join(", ")}: ${numeriFermi.length === 1 ? "scollegato, non riceve e non invia" : "scollegati, non ricevono e non inviano"} messaggi.`,
      azione: "Apri", onAzione: () => navigate("/admin/marketing/whatsapp-locale/numeri"),
    });
  }
  if (sitiInErrore.length > 0) {
    avvisi.push({
      scheda: "siti-google",
      messaggio: `${sitiInErrore.slice(0, 3).map((s) => s.nome).join(", ")}${sitiInErrore.length > 3 ? ` e altri ${sitiInErrore.length - 3}` : ""}: l'ultimo aggiornamento da Google non è riuscito.`,
      azione: "Apri", onAzione: () => navigate("/admin/sito?scheda=google"),
    });
  }

  return (
    <div className="space-y-5">
      <IntegrationsGrid
        items={schede}
        statuses={statuses}
        avvisi={avvisi}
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
