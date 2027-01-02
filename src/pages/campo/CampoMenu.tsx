/**
 * Menu App — le sezioni campo che NON stanno già in barra o in testata.
 * Home, Lavori, Timbra e Chat sono nella barra in basso, Impostazioni e avvisi nella testata: ripeterli qui
 * (e una ricerca su una dozzina di icone) faceva solo cercare più a lungo. Sostituisce la sidebar su mobile.
 */
import type { ComponentType } from "react";
import { useNavigate } from "react-router-dom";
import {
  Clock, CalendarDays, Receipt,
  CreditCard, FileText, Ticket, LogOut,
  ClipboardCheck, CheckSquare, Package, ListChecks, Truck, ShoppingBag, Wallet,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useIsCampo } from "@/hooks/useIsCampo";
import { useMieiMezzi } from "@/hooks/useMezzi";
import { cn } from "@/lib/utils";
import { useLinguaCampo } from "@/lib/campo/lingua/LinguaCampo";
import { ClipboardList, Euro, Languages, ShieldAlert, Users, UtensilsCrossed, Wrench } from "lucide-react";
import { useBuoniPastoCampo } from "@/hooks/campo/useBuoniPastoCampo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useFieldSurveyAccess } from "@/hooks/useFieldSurveys";

interface AppItem {
  icon: ComponentType<{ className?: string }>;
  label: string;
  url: string;
  color: string; // tailwind bg + text classes
}

interface AppSection {
  title: string;
  items: AppItem[];
}

export default function CampoMenu() {
  const navigate = useNavigate();
  const { t, lingua } = useLinguaCampo();
  const { profile, signOut } = useAuth();
  const { isOperaio } = useIsCampo();
  const surveyAccess = useFieldSurveyAccess();
  // «Il mio mezzo» compare solo a chi ha un mezzo in carico: sul telefono il meno è meglio.
  const { data: mieiMezzi = [] } = useMieiMezzi(isOperaio);
  // «Buoni pasto» solo a chi li ha: azienda che li usa e persona abilitata.
  const buoniPasto = useBuoniPastoCampo();
  const conBuoni = isOperaio && !buoniPasto.caricamento && buoniPasto.motivo === null && !buoniPasto.errore;

  const initials = (profile?.first_name?.[0] ?? "") + (profile?.last_name?.[0] ?? "");
  const roleLabel = isOperaio ? "Operaio" : "Subappaltatore";

  // Sezioni per operaio
  const operaioSections: AppSection[] = [
    {
      title: "Lavoro",
      items: [
        { icon: CheckSquare, label: "Attività", url: "/campo/attivita", color: "text-teal-600 bg-teal-50" },
        // Manutenzioni e assistenze assegnate a me (26/11/2026).
        { icon: Wrench, label: "Interventi", url: "/campo/interventi", color: "text-blue-700 bg-blue-50" },
        // Il rapportino si scrive dal cantiere (e lì si detta a voce): niente voce doppia.
        { icon: ListChecks, label: "Avanzamento", url: "/campo/avanzamento", color: "text-cyan-600 bg-cyan-50" },
        { icon: Package, label: "Magazzino", url: "/campo/magazzino", color: "text-amber-700 bg-amber-50" },
        { icon: ShoppingBag, label: "Bolle / DDT", url: "/campo/ddt", color: "text-orange-700 bg-orange-50" },
        { icon: ShoppingBag, label: "Merce presa", url: "/campo/merce", color: "text-orange-700 bg-orange-50" },
        { icon: Truck, label: mieiMezzi.length ? "Mezzi e attrezzi" : "Prendi un mezzo (QR)", url: mieiMezzi.length ? "/campo/mezzi" : "/campo/mezzi?scansiona=1", color: "text-slate-700 bg-slate-100" },
      ],
    },
    {
      title: "HR e Personale",
      items: [
        { icon: Clock, label: "Presenze", url: "/campo/presenze", color: "text-teal-600 bg-teal-50" },
        { icon: CalendarDays, label: "Ferie e permessi", url: "/campo/ferie", color: "text-orange-600 bg-orange-50" },
        { icon: Wallet, label: "Spese", url: "/campo/spese", color: "text-emerald-700 bg-emerald-50" },
        { icon: Receipt, label: "Cedolini", url: "/campo/cedolini", color: "text-pink-600 bg-pink-50" },
        ...(conBuoni ? [{ icon: UtensilsCrossed, label: "Buoni pasto", url: "/campo/buoni-pasto", color: "text-lime-700 bg-lime-50" }] : []),
        { icon: CreditCard, label: "Tesserino", url: "/campo/tesserino", color: "text-cyan-600 bg-cyan-50" },
      ],
    },
    {
      title: "Documenti e assistenza",
      items: [
        { icon: FileText, label: "Documenti", url: "/campo/documenti", color: "text-slate-600 bg-slate-50" },
        { icon: Ticket, label: "Segnala", url: "/campo/ticket/nuovo", color: "text-amber-600 bg-amber-50" },
        { icon: ShieldAlert, label: "Sicurezza: segnala", url: "/campo/sicurezza/segnala", color: "text-red-600 bg-red-50" },
      ],
    },
  ];

  // Sezioni per subappaltatore
  const subSections: AppSection[] = [
    {
      title: "Lavoro",
      items: [
        { icon: CheckSquare, label: "Attività", url: "/campo/attivita", color: "text-teal-600 bg-teal-50" },
        { icon: ClipboardCheck, label: "Avanzamento", url: "/campo/avanzamento", color: "text-cyan-600 bg-cyan-50" },
        { icon: Wrench, label: "Interventi", url: "/campo/interventi", color: "text-blue-700 bg-blue-50" },
        { icon: Euro, label: "Contratto e pagamenti", url: "/campo/contratti", color: "text-emerald-700 bg-emerald-50" },
        { icon: ClipboardList, label: "Ordini dall'impresa", url: "/campo/ordini-servizio", color: "text-amber-700 bg-amber-50" },
        { icon: Users, label: "I miei operai", url: "/campo/operai-ditta", color: "text-sky-700 bg-sky-50" },
      ],
    },
    {
      title: "Documenti e assistenza",
      items: [
        { icon: FileText, label: "Documenti", url: "/campo/documenti", color: "text-slate-600 bg-slate-50" },
        { icon: Ticket, label: "Segnala", url: "/campo/ticket/nuovo", color: "text-amber-600 bg-amber-50" },
        { icon: ShieldAlert, label: "Sicurezza: segnala", url: "/campo/sicurezza/segnala", color: "text-red-600 bg-red-50" },
      ],
    },
  ];

  const sections = isOperaio ? operaioSections : subSections;
  if (surveyAccess.data?.can_view) sections[0].items.push({icon:ClipboardCheck,label:"Sopralluoghi",url:"/campo/sopralluoghi",color:"text-blue-700 bg-blue-50"});

  return (
    <div className="space-y-5 max-w-3xl mx-auto pb-8">
      {/* Header con profilo */}
      <div className="flex items-center gap-3">
        <Avatar className="h-10 w-10 shrink-0">
          <AvatarFallback className="bg-primary/10 text-primary font-semibold">
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <p className="text-base font-bold text-foreground truncate">
            {profile?.first_name} {profile?.last_name}
          </p>
          <p className="text-xs text-muted-foreground">{t(roleLabel)}</p>
        </div>
        <button
          onClick={() => signOut()}
          className="w-10 h-10 rounded-xl bg-red-50 flex items-center justify-center active:scale-95 transition-all"
          title={t("Esci")}
          aria-label={t("Esci")}
        >
          <LogOut className="w-5 h-5 text-red-500" />
        </button>
      </div>

      {/* Lingua: sempre in vista, anche per chi non legge l'italiano (icona + nome nella propria lingua). */}
      <button data-guida-info="lingua" type="button" onClick={() => navigate("/campo/impostazioni?tab=lingua")}
        className="flex min-h-12 w-full items-center gap-3 rounded-2xl border bg-background px-4 text-start">
        <Languages className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm font-semibold">{t("Lingua")}</span>
        <span className="text-sm text-muted-foreground" dir={lingua.rtl ? "rtl" : "ltr"}>{lingua.nome}</span>
      </button>

      {/* Sezioni categorizzate */}
      {sections.map((section) => (
        <div key={section.title} className="bg-background border border-border/60 rounded-2xl p-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-4">
            {t(section.title)}
          </p>
          <div className="grid grid-cols-4 gap-x-2 gap-y-4">
            {section.items.map((item) => {
              const [textColor, bgColor] = item.color.split(" ");
              return (
                <button
                  key={item.url + item.label}
                  onClick={() => navigate(item.url)}
                  className="flex flex-col items-center gap-2 py-1 rounded-xl transition-all active:scale-95"
                >
                  <div className={cn(
                    "w-14 h-14 rounded-2xl flex items-center justify-center transition-all",
                    bgColor
                  )}>
                    <item.icon className={cn("w-6 h-6", textColor)} />
                  </div>
                  <span className="text-xs font-medium text-foreground text-center leading-tight line-clamp-2 max-w-[80px]">
                    {t(item.label)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
