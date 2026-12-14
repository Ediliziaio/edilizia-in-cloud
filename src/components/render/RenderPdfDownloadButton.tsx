import { useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useBranding } from "@/hooks/useBranding";
import {
  downloadRenderBeforeAfterPdf,
  type RenderPdfMetadataItem,
} from "@/lib/render/renderPdf";

import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
interface RenderPdfDownloadButtonProps {
  beforeUrl?: string | null;
  beforeLabel?: string;
  afterUrl?: string | null;
  title: string;
  subtitle?: string;
  filename: string;
  metadata?: RenderPdfMetadataItem[];
  size?: "sm" | "default";
  variant?: "default" | "outline" | "secondary";
  className?: string;
  allowMobile?: boolean;
  label?: string;
  completeMetadata?: boolean;
  allowQuote?:boolean;
  proposals?: import("@/lib/render/renderPdf").DownloadRenderPdfArgs["proposals"];
}

export function RenderPdfDownloadButton({
  beforeUrl,
  beforeLabel,
  afterUrl,
  title,
  subtitle,
  filename,
  metadata,
  size = "sm",
  variant = "outline",
  className,
  allowMobile = false,
  label,
  completeMetadata = false,
  proposals,
  allowQuote=false,
}: RenderPdfDownloadButtonProps) {
  const t = useT();
  const isMobile = useIsMobile();
  const [attachment,setAttachment]=useState<{url:string;file:File}|null>(null)
  const quote=attachment?.url===afterUrl?attachment?.file:undefined
  const [loading, setLoading] = useState(false);
  const { effectiveCompany } = useAuth();
  const { branding } = useBranding();
  const companyLogoUrl =
    branding?.logo_url ||
    branding?.email_header_logo_url ||
    (effectiveCompany as { logo_url?: string | null } | null)?.logo_url ||
    null;

  const handleClick = async () => {
    if (!afterUrl) return;
    setLoading(true);
    try {
      await downloadRenderBeforeAfterPdf({
        beforeUrl,
        beforeLabel,
        afterUrl,
        title,
        subtitle,
        filename,
        metadata,
        companyLogoUrl,
        quote,
        proposals,
        includeAllMetadata: completeMetadata,
      });
      toast.success(t("PDF render creato"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("PDF non generato"));
    } finally {
      setLoading(false);
    }
  };

  // I flussi precedenti mantengono la propria configurazione; il dettaglio comune abilita anche il telefono.
  if (isMobile && !allowMobile) return null;

  return (<>
    {allowQuote && afterUrl && <label className="cursor-pointer rounded-md border px-3 py-2 text-sm focus-within:ring-2">
      {quote?"Cambia preventivo":"Allega preventivo PDF"}
      <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={loading} onChange={event=>{
        const file=event.target.files?.[0]
        event.target.value=""
        if(!file)return
        if(!/\.pdf$/i.test(file.name)||file.size>20*1024*1024){toast.error("Scegli un PDF fino a 20 MB");return}
        setAttachment({url:afterUrl,file})
      }}/>
    </label>}
    {quote&&<div className="w-full break-words rounded-lg bg-muted p-2 text-xs">
      {quote.name} · Le pagine saranno aggiunte in locale. Conserva l’originale per le firme digitali.
      <button type="button" disabled={loading} className="ml-2 underline" onClick={()=>setAttachment(null)}>Rimuovi</button>
    </div>}
    <Button
      variant={variant}
      size={size}
      className={className}
      onClick={handleClick}
      disabled={!afterUrl || loading}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
      ) : (
        <FileDown className="h-4 w-4 mr-2" />
      )}
      {quote?"Scarica render e preventivo":label || <><span className="hidden sm:inline">{t("Scarica PDF")}</span><span className="sm:hidden">PDF</span></>}
    </Button></>
  );
}
