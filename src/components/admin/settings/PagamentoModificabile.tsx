/** Un pagamento dello storico: si tocca per correggerne importo o data, o per toglierlo. */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { elencoPagamenti } from "./formatoServizi";

export interface PagamentoRegistrato { id: string; importo: number; data: string }

export function PagamentoModificabile({ pagamento, disabled, onFatto }: { pagamento: PagamentoRegistrato; disabled: boolean; onFatto: () => void }) {
  const [aperto, setAperto] = useState(false);
  const [importo, setImporto] = useState("");
  const [data, setData] = useState("");
  const [conferma, setConferma] = useState(false);
  const nuovo = Math.round((Number(importo) || 0) * 100) / 100;
  const uguale = nuovo === Number(pagamento.importo) && data === pagamento.data;
  const scrivi = useMutation({
    mutationFn: async (valore: number) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc("aedix_correggi_pagamento", { p_id: pagamento.id, p_importo: valore, p_data: valore === 0 ? pagamento.data : data, p_prima_importo: pagamento.importo, p_prima_data: pagamento.data });
      if (error) throw error;
    },
    onSuccess: (_, valore) => { setAperto(false); onFatto(); toast.success(valore === 0 ? "Pagamento tolto" : "Pagamento corretto"); },
    onError: (e: unknown) => { onFatto(); toast.error("Pagamento non modificato", { description: messaggioErrore(e) }); },
  });
  const testo = elencoPagamenti([pagamento]);
  return (
    <Popover open={aperto} onOpenChange={(v) => { if (v) { setImporto(String(pagamento.importo)); setData(pagamento.data); setConferma(false); } setAperto(v); }}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} aria-label={`Correggi il pagamento di ${testo}`} className="rounded-full bg-emerald-500/[0.14] inline-flex h-7 items-center px-2.5 text-xs tabular-nums text-emerald-800 hover:ring-2 hover:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none dark:text-emerald-300">{testo}</button>
      </PopoverTrigger>
      <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] space-y-2 p-3.5" collisionPadding={12}>
        <p className="text-sm font-semibold">Correggi questo pagamento</p>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); scrivi.mutate(nuovo); }}>
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={importo} onChange={(e) => setImporto(e.target.value)} aria-label="Importo del pagamento" className="h-9" />
            <Input type="date" value={data} onChange={(e) => setData(e.target.value)} aria-label="Data del pagamento" className="h-9" />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={scrivi.isPending} onClick={() => (conferma ? scrivi.mutate(0) : setConferma(true))}>{conferma ? "Sì, toglilo" : "Togli"}</Button>
            <Button type="submit" size="sm" className="flex-1 gap-1.5" disabled={nuovo <= 0 || !data || uguale || scrivi.isPending}>{scrivi.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Salva</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
