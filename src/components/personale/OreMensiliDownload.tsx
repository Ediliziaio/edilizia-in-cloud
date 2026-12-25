import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileSpreadsheet, FileText, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
import { useAuth } from "@/contexts/AuthContext";
import { costiOreIndividuali } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { HrExportPackage } from "@/lib/personale/hrExportDocuments";
import { resolveSelectedAccessRole } from "@/lib/auth/multiCompany";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PresenzeDownloadContext } from "./PresenzeDownloadContext";

type Formato = "xlsx" | "pdf";
export interface AzioneOreMensili {
  id: string;
  label: string;
  disabled?: boolean;
  ambito?: "cantieri" | "costi";
  onSelect: () => void;
}
export interface OreMensiliDownloadProps {
  mese: string;
  source: "hr" | "cantieri";
  companyId: string | null | undefined;
  label: string;
  disabled?: boolean;
  scopeKey: string;
  versioneDati?: unknown;
  prepara: (formato: Formato, companyName: string) => HrExportPackage;
  azioniAggiuntive?: readonly AzioneOreMensili[];
}

/** Scarica solo lo snapshot già letto dalla vista, senza interrogazioni o scritture aziendali. */
export function OreMensiliDownload({ mese, source, companyId, label, disabled, scopeKey, versioneDati, prepara, azioniAggiuntive = [] }: OreMensiliDownloadProps) {
  const t = useT();
  const auth = useAuth();
  const p = costiOreIndividuali(usePermissions());
  const target = useContext(PresenzeDownloadContext);
  const consentito = !!auth.user?.id && !!companyId && companyId === auth.effectiveCompany?.id && !p.isLoading && !p.actionPolicyInvalid &&
    (source === "hr" ? p.canViewPersone : p.canViewOrders && p.canViewEmployees && p.canViewGiornaleLavori);
  const valido = /^\d{4}-(0[1-9]|1[0-2])$/.test(mese);
  const bloccato = !!disabled || !consentito || !valido;
  const accessoCantieri = !!(p.canViewOrders && p.canViewEmployees && p.canViewGiornaleLavori);
  const azioniVisibili = azioniAggiuntive.filter(a => !a.ambito || accessoCantieri && (a.ambito !== "costi" || p.canViewCosts));
  const chiaveAzioni = azioniVisibili.map(a => JSON.stringify([a.id, !!a.disabled, a.ambito])).join("|");
  const menuBloccato = !consentito || !valido || bloccato && !azioniVisibili.some(a => !a.disabled);
  const ruoloAzienda = resolveSelectedAccessRole({ globalRole: auth.role ?? null,
    accesses: auth.multiCompanyAccesses ?? [], selectedCompanyId: auth.selectedMultiCompanyId });
  const chiave = String(JSON.stringify([auth.user?.id, auth.effectiveCompany?.id, auth.effectiveCompany?.name,
    ruoloAzienda, auth.role, auth.viewAsRole, auth.viewAsUserId, p.actionPermissionsRevision, companyId, mese, source, scopeKey, bloccato,
    accessoCantieri, p.canViewCosts, chiaveAzioni]));
  const contesto = useRef<object | null>(null);
  const operazione = useRef<object | null>(null);
  const identitaContesto = useMemo(() => ({ chiave, versioneDati }), [chiave, versioneDati]);
  const [inCorso, setInCorso] = useState<{ contesto: object; chiave: string; versioneDati: unknown; formato: Formato } | null>(null);
  const [esito, setEsito] = useState<{ chiave: string; versioneDati: unknown; errore: boolean; testo: string } | null>(null);
  useLayoutEffect(() => {
    contesto.current = identitaContesto;
    return () => { contesto.current = null; operazione.current = null; };
  }, [identitaContesto]);
  const busy = inCorso?.contesto === identitaContesto ? inCorso.formato : null;

  async function scarica(formato: Formato) {
    if (bloccato || !contesto.current || operazione.current || !auth.effectiveCompany) return;
    const snapshot = contesto.current;
    const token = {};
    operazione.current = token;
    setInCorso({ contesto: snapshot, chiave, versioneDati, formato });
    setEsito(null);
    const attuale = () => contesto.current === snapshot && operazione.current === token;
    try {
      const pack = prepara(formato, auth.effectiveCompany.name);
      if (pack.month !== mese || pack.companyName !== auth.effectiveCompany.name) throw new Error(t("Il contesto del prospetto non corrisponde alla vista."));
      const { creaHrPdf, creaHrXlsx } = await import("@/lib/personale/hrExportDocuments");
      if (!attuale()) return;
      const bytes = formato === "xlsx" ? await creaHrXlsx(pack) : new Uint8Array(await creaHrPdf(pack));
      if (!attuale()) return;
      scaricaBlob(new Blob([bytes], { type: formato === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf" }),
      `ore-mese-${mese}-${source}.${formato}`);
      setEsito({ chiave, versioneDati, errore: false, testo: t("Download avviato con tutti i risultati dei filtri scelti.") });
    } catch (error) {
      if (attuale()) setEsito({ chiave, versioneDati, errore: true,
        testo: error instanceof Error ? error.message : t("Impossibile preparare il prospetto. Riprova.") });
    } finally {
      if (operazione.current === token) { operazione.current = null; setInCorso(null); }
    }
  }

  function azioneAggiuntiva(azione: AzioneOreMensili) {
    if (!consentito || !valido || azione.disabled || operazione.current || contesto.current !== identitaContesto ||
      !azioniVisibili.includes(azione)) return;
    setEsito(null);
    const esegui = azione.onSelect;
    try { esegui(); }
    catch (error) { setEsito({ chiave, versioneDati, errore: true, testo: error instanceof Error ? error.message : t("Impossibile preparare il documento.") }); }
  }

  const contenuto = <div className="relative" aria-label={t("Download diretto delle ore mensili")}>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button size="sm" variant="outline" className={`${BOTTONE_SECONDARIO} max-sm:hidden`} disabled={menuBloccato || !!busy}>
        <Download aria-hidden="true" />{busy ? t("Preparazione…") : t("Scarica")}<ChevronDown aria-hidden="true" />
      </Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel className="space-y-1 whitespace-normal">
          <span className="block">{t("Ore del mese")} · {mese}</span>
          <span className="block text-xs font-normal text-muted-foreground">{source === "hr" ? t("Presenze HR") : t("Ore dei cantieri")}{" · "}{label}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={bloccato} className="min-h-11 gap-2" onSelect={() => void scarica("xlsx")}><FileSpreadsheet className="size-4" aria-hidden="true" />{t("Excel · ore del mese")}</DropdownMenuItem>
        <DropdownMenuItem disabled={bloccato} className="min-h-11 gap-2" onSelect={() => void scarica("pdf")}><FileText className="size-4" aria-hidden="true" />{t("PDF · ore del mese")}</DropdownMenuItem>
        {!!azioniVisibili.length && <><DropdownMenuSeparator /><DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("Altri formati")}</DropdownMenuLabel>
          {azioniVisibili.map(a => <DropdownMenuItem key={a.id} disabled={a.disabled} className="min-h-11 gap-2" onSelect={() => azioneAggiuntiva(a)}><FileSpreadsheet aria-hidden="true" className="size-4" />{a.label}</DropdownMenuItem>)}
        </>}
        <p className="px-2 py-1 text-xs text-muted-foreground">{t("Rispetta il mese e i filtri scelti.")}{source === "hr" && ` ${t("Include le causali HR.")}`}</p>
      </DropdownMenuContent>
    </DropdownMenu>
    {esito?.chiave === chiave && esito.versioneDati === versioneDati && <p role={esito.errore ? "alert" : "status"}
      className={esito.errore ? "absolute right-0 top-full z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-red-200 bg-white p-3 text-sm text-red-700 shadow-sm" : "sr-only"}>{esito.testo}</p>}
  </div>;
  return target ? createPortal(contenuto, target) : contenuto;
}
