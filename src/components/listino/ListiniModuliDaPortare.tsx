/**
 * Avviso in «Manodopera e servizi»: voci rimaste nei vecchi listini lavorazioni dei moduli
 * (Ristrutturazione, Bagni, Tetti…), che le pagine /azienda/<modulo>/listino mostravano e che
 * qui non si vedono. Un clic le porta qui con area, capitolo, costi e prezzo; da lì in poi il
 * preventivatore del modulo le prende da questa pagina (migrazione 20291221191742).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { LISTINI_MODULO, type ModuloListino } from "@/lib/tariffe/listinoModulo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;

interface DaPortare {
  modulo: ModuloListino;
  da_portare: number;
}

export function ListiniModuliDaPortare({ companyId, puoModificare }: { companyId: string | null | undefined; puoModificare: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const confirm = useConfirm();

  const { data: righe = [] } = useQuery({
    queryKey: ["listini-moduli-da-portare", companyId],
    enabled: !!companyId && puoModificare,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await sb().rpc("listini_moduli_da_portare", { p_company_id: companyId });
      if (error) throw error;
      return ((data ?? []) as DaPortare[]).filter((r) => r.modulo in LISTINI_MODULO && r.da_portare > 0);
    },
  });

  const porta = useMutation({
    mutationFn: async (moduli: ModuloListino[]) => {
      let portate = 0;
      for (const modulo of moduli) {
        const { data, error } = await sb().rpc("listino_modulo_porta_in_manodopera", {
          p_modulo: modulo,
          p_company_id: companyId,
        });
        if (error) throw error;
        portate += Number((data as { portate?: number } | null)?.portate ?? 0);
      }
      return portate;
    },
    onSuccess: (portate) => {
      toast.success(t("Voci portate in «Manodopera e servizi»"), {
        description: t("{n} voci ora sono qui, con area e capitolo.", { n: String(portate) }),
      });
    },
    onError: (e) => toast.error(t("Spostamento non riuscito"), { description: (e as Error).message }),
    // Anche a metà strada: le aree già portate si vedono subito.
    onSettled: () => {
      void qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey[0];
          return typeof k === "string" && (k.startsWith("tariffe") || k.startsWith("listini-moduli") || k.includes("-listino-"));
        },
      });
    },
  });

  if (!puoModificare || righe.length === 0) return null;

  const totale = righe.reduce((s, r) => s + r.da_portare, 0);
  const aree = righe.map((r) => t(LISTINI_MODULO[r.modulo].nome)).join(", ");

  const chiedi = async () => {
    const ok = await confirm({
      title: t("Portare qui le voci dei vecchi listini lavorazioni?"),
      description: t(
        "Le {n} voci ({aree}) diventano voci di questa pagina, ognuna con la sua area, lo stesso capitolo, gli stessi costi e lo stesso prezzo. I preventivatori le prenderanno da qui. I preventivi già fatti non cambiano.",
        { n: String(totale), aree },
      ),
      confirmLabel: t("Porta qui"),
    });
    if (ok) porta.mutate(righe.map((r) => r.modulo));
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm dark:border-amber-700 dark:bg-amber-950/30">
      <p className="min-w-0 text-amber-900 dark:text-amber-100">
        {t("Nei vecchi listini lavorazioni ({aree}) ci sono {n} voci che qui non si vedono.", { aree, n: String(totale) })}
      </p>
      <Button type="button" size="sm" onClick={() => void chiedi()} disabled={porta.isPending}>
        {porta.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ArrowRightLeft className="mr-1.5 h-4 w-4" />}
        {t("Porta qui ({n})", { n: String(totale) })}
      </Button>
    </div>
  );
}
