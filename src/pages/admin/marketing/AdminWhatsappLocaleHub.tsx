/**
 * WhatsApp Locale — un solo posto, tre tab.
 *
 * Prima c'erano due voci di menu (inbox e campagne) che si accendevano
 * insieme, e i numeri stavano altrove (Impostazioni): per collegare un numero
 * e poi usarlo bisognava girare per tre pagine. Qui: Conversazioni, Campagne,
 * Numeri e regole — stessa pagina, l'URL cambia con il tab cosi' i link
 * profondi (?chat=…, /campagne) continuano a funzionare.
 */

import { lazy, Suspense } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Loader2, MessageCircle, Send, Smartphone } from "lucide-react";
import { RequireSuperAdmin } from "@/components/auth/RequireSuperAdmin";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";

const Inbox = lazy(() => import("@/pages/admin/marketing/AdminWhatsappLocaleInbox"));
const Campagne = lazy(() => import("@/pages/admin/marketing/AdminWhatsappLocaleCampagne"));
const Numeri = lazy(() => import("@/components/admin/settings/whatsapp-locale/WhatsappLocalePanel"));

const BASE = "/admin/marketing/whatsapp-locale";
const SCHEDE = [
  { id: "conversazioni", label: "Conversazioni", icon: MessageCircle },
  { id: "campagne", label: "Campagne", icon: Send },
  { id: "numeri", label: "Numeri e regole", icon: Smartphone },
] as const;
type Tab = (typeof SCHEDE)[number]["id"];

function tabDaPath(pathname: string): Tab {
  if (pathname.startsWith(`${BASE}/campagne`)) return "campagne";
  if (pathname.startsWith(`${BASE}/numeri`)) return "numeri";
  return "conversazioni";
}

const Attesa = () => (
  <div role="status" aria-label="Caricamento" className="flex items-center justify-center py-20">
    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
  </div>
);

export default function AdminWhatsappLocaleHub() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const tab = tabDaPath(pathname);

  const vai = (t: string) => {
    if (t === "campagne") navigate(`${BASE}/campagne`);
    else if (t === "numeri") navigate(`${BASE}/numeri`);
    // La query (?chat=…) ha senso solo sulle conversazioni.
    else navigate(`${BASE}${tab === "conversazioni" ? search : ""}`);
  };

  return (
    // «dal telefono» lo distingue dal WhatsApp ufficiale di Meta.
    <PaginaAzienda titolo="WhatsApp dal telefono" icona={Smartphone} schede={{ label: "Sezioni di WhatsApp dal telefono", voci: SCHEDE, scelta: tab, onCambia: vai }}>
      <TabsContent value={tab} className="mt-0 space-y-3">
        <Suspense fallback={<Attesa />}>
          {tab === "conversazioni" && <Inbox />}
          {tab === "campagne" && <Campagne />}
          {tab === "numeri" && (
            // Collegare numeri e scrivere regole e' roba da super admin (le RLS
            // lo sono gia'): il tab lo dice invece di fallire in silenzio.
            <RequireSuperAdmin><Numeri /></RequireSuperAdmin>
          )}
        </Suspense>
      </TabsContent>
    </PaginaAzienda>
  );
}
