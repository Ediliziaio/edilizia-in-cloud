/**
 * ExportButton — bottone universale "Esporta Excel" con loader.
 */

import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/controllo-gestione/ui/stile";

interface Props {
  /** Async function che esegue l'export e ritorna quando il download è partito */
  onExport: () => Promise<void>;
  label?: string;
  size?: "default" | "sm" | "lg";
  variant?: "default" | "outline" | "ghost";
}

export function ExportButton({
  onExport,
  label = "Esporta Excel",
  size = "sm",
  variant = "outline",
}: Props) {
  const t = useT();
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const isMobile = useIsMobile();

  const handle = async () => {
    setLoading(true);
    try {
      await onExport();
      toast({ title: t("File scaricato") });
    } catch (e) {
      toast({
        title: t("Esportazione non riuscita"),
        description: e instanceof Error && e.message ? e.message : t("Riprova tra qualche secondo."),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Niente export su telefono: spento qui, non in ogni tab che lo monta.
  if (isMobile) return null;

  return (
    <Button onClick={handle} disabled={loading} size={size} variant={variant}>
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Download className="h-4 w-4" />
      )}
      {t(label)}
    </Button>
  );
}
