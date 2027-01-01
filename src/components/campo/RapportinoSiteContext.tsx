import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { HardHat, Info } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function RapportinoSiteContext({ orderId, companyId, compatto = false, dettagli = false }: { orderId?: string; companyId: string | null; compatto?: boolean; dettagli?: boolean }) {
  const t = useT();
  const { data: order, isError, isLoading, refetch } = useQuery({
    queryKey: ["campo-rapportino-cantiere", companyId, orderId],
    enabled: !!orderId && !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("orders")
        .select("id, order_code, description, indirizzo_lavori")
        .eq("id", orderId!).eq("company_id", companyId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  if (compatto) {
    const indirizzo = [order?.order_code, order?.description || order?.indirizzo_lavori].filter(Boolean).join(" · ");
    if (dettagli && indirizzo) return (
      <Dialog>
        <DialogTrigger asChild>
          <button type="button" aria-label={t("Cantiere della registrazione")} title={indirizzo}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg text-left text-sm font-semibold text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary">
            <Info className="size-5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{indirizzo}</span>
          </button>
        </DialogTrigger>
        <DialogContent className="max-w-md">
          <DialogTitle className="pr-10">{t("Cantiere del rapportino")}</DialogTitle>
          <DialogDescription className="text-base text-foreground [overflow-wrap:anywhere]">
            {indirizzo}
            {order?.indirizzo_lavori && order.description && order.indirizzo_lavori !== order.description &&
              <span className="mt-2 block">{order.indirizzo_lavori}</span>}
          </DialogDescription>
          <DialogClose className="min-h-11 rounded-full bg-muted font-semibold">{t("Chiudi")}</DialogClose>
        </DialogContent>
      </Dialog>
    );
    return <p aria-label={t("Cantiere della registrazione")} title={indirizzo} className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
      {indirizzo || t("Cantiere")}
    </p>;
  }
  return <div className="mt-2 flex min-w-0 items-start gap-2 text-sm" aria-label={t("Cantiere del rapportino")}>
    <HardHat className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
    <div className="min-w-0">
      {order ? <>
        <p className="font-semibold text-foreground">{order.order_code || t("Cantiere")}</p>
        <p className={dettagli ? "break-words text-muted-foreground" : "line-clamp-2 break-words text-muted-foreground"}>{order.description || order.indirizzo_lavori}</p>
      </> : <p className="text-muted-foreground">{isLoading ? t("Caricamento cantiere…") : t("Dati del cantiere non disponibili")}</p>}
      {isError && <button type="button" onClick={() => refetch()} className="min-h-11 text-primary underline">{t("Riprova cantiere")}</button>}
    </div>
  </div>;
}
