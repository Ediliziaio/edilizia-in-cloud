/** L'icona accanto al titolo di ogni pagina delle Impostazioni: la stessa che la pagina ha nel menu. */
import {
  AtSign, Banknote, Bell, Bot, Brain, Building2, CalendarDays, ClipboardList, FileCheck, FileSignature, FileText, FolderOpen, FormInput, GitBranch,
  Globe, HardHat, ImagePlus, Key, Landmark, Layers, ListChecks, ListOrdered, Mail, MapPin, Package, Paintbrush, ToggleRight, Phone, Plug, QrCode, RefreshCw,
  Settings, Shield, SlidersHorizontal, Tag, ThumbsDown, Truck, Users, Wallet, Workflow, type LucideIcon,
} from "lucide-react";
import { gruppoDellaSezione, type GruppoImpostazioni } from "./gruppiImpostazioni";

const DEI_GRUPPI: Record<GruppoImpostazioni["id"], LucideIcon> = { listino: Package, modelli: Paintbrush, firma: FileSignature };

const PER_SEZIONE: Record<string, LucideIcon> = {
  "mio-profilo": Users, notifiche: Bell, profilo: Building2, sedi: MapPin, "documenti-azienda": FileCheck, branding: Paintbrush, sezioni: ToggleRight,
  persone: Users, utenti: Users, "sicurezza-privacy": Shield, "esporta-dati": Shield,
  "ai-memoria": Brain, "ai-automazioni": Bot, "silvio-commesse": Bot, "ai-test-lab": Bot, "catalogo-render": ImagePlus,
  automazioni: Workflow, "automazioni-finanza": RefreshCw, "da-approvare": ListChecks,
  "stati-ordine": ListOrdered, "cartelle-documenti": FolderOpen, "calendari-lavori": HardHat, "programmazione-operativa": ClipboardList,
  "rapportini-cantiere": ClipboardList, "modelli-fasi": ListChecks, "modelli-pagamento": Banknote, "commesse-generali": Layers,
  "acquisti-materiali": Truck, "categorie-costi": FolderOpen, fornitori: Truck, sopralluoghi: ClipboardList, "qr-codici": QrCode,
  finanziamenti: Banknote, "listini-serramenti": Package, "modelli-pdf": FileText,
  tag: Tag, "campi-personalizzati": SlidersHorizontal, sequenze: GitBranch, "motivi-perdita": ThumbsDown, "form-builder": FileText,
  calendari: CalendarDays, "lead-forms": FormInput,
  integrazioni: Plug, api: Key, webhook: Globe, "dominio-email": AtSign, "preferenze-email": Mail, "numeri-telefono": Phone,
  fatturazione: FileText, banca: Landmark, abbonamento: Wallet, crediti: Wallet,
};

export function iconaDellaSezione(sezione: string | null | undefined): LucideIcon {
  const gruppo = gruppoDellaSezione(sezione);
  return (gruppo && DEI_GRUPPI[gruppo.id]) ?? (sezione && PER_SEZIONE[sezione]) ?? Settings;
}

/** Le icone dei cinque gruppi del menu (`buildSettingsGroups`). */
const PER_GRUPPO: Record<string, LucideIcon> = { "Azienda e persone": Building2, Cantieri: HardHat, "Preventivi e vendite": FileText, Soldi: Wallet, Avanzate: SlidersHorizontal };
export const iconaDelGruppo = (nome: string): LucideIcon => PER_GRUPPO[nome] ?? Settings;
