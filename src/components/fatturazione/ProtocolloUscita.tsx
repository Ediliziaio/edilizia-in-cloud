/**
 * Il protocollo di cantiere di un'uscita senza fattura («Che-USF-3»). Lo assegna il database al
 * salvataggio; qui si corregge, come sulle fatture ricevute: altro numero o altra cartella.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { messaggioErrore } from "@/lib/messaggioErrore";

type Cantiere = { id: string; order_code: string | null; description: string | null; protocollo_sigla: string | null };

export function ProtocolloUscita({ companyId, costo, etichetta, onChiudi, aggiorna }: {
  companyId: string; costo: { id: string; name: string }; etichetta: string | null; onChiudi: () => void; aggiorna: () => void;
}) {
  const t = useT();
  const [scelta, setScelta] = useState<string | null>(null);
  const [numero, setNumero] = useState<string | null>(null);
  const dati = useQuery({
    queryKey: ["uscite-senza-fattura", companyId, "protocollo", costo.id],
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("uscite_protocolli" as never)
        .select("cartella, numero_cartella").eq("company_id", companyId).eq("costo", costo.id).single();
      if (error) throw error;
      const attuale = data as unknown as { cartella: string | null; numero_cartella: number | null };
      // Le commesse generali, quelle con una sigla e la cartella in cui sta adesso.
      const anche = attuale.cartella && attuale.cartella !== "SG" ? `,id.eq.${attuale.cartella}` : "";
      const cantieri = await tutteLePagine<Cantiere>((da, a) => supabase.from("orders" as never)
        .select("id, order_code, description, protocollo_sigla").eq("company_id", companyId).is("deleted_at", null)
        .or(`workflow_kind.eq.generale,protocollo_sigla.not.is.null${anche}`)
        .order("order_code").order("id").range(da, a) as never);
      return { ...attuale, cantieri };
    },
  });
  const cartella = scelta ?? dati.data?.cartella ?? "";
  const stessa = cartella === (dati.data?.cartella ?? "");
  const testo = numero ?? (stessa ? String(dati.data?.numero_cartella ?? "") : "");
  const valido = !testo || (/^\d{1,9}$/.test(testo) && Number(testo) > 0);
  const cambiato = !stessa || (!!testo && Number(testo) !== Number(dati.data?.numero_cartella));
  const salva = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("uscita_protocolla_cantiere" as never, {
        p_company: companyId, p_costo: costo.id, p_cartella: cartella, p_numero: testo ? Number(testo) : null,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => { aggiorna(); toast.success(t("Protocollo aggiornato")); onChiudi(); },
    onError: e => toast.error(t("Protocollo non assegnato"), { description: messaggioErrore(e), duration: 10000 }),
  });
  return (
    <Dialog open onOpenChange={v => { if (!v && !salva.isPending) onChiudi(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{etichetta ? t("Protocollo {numero}", { numero: etichetta }) : t("Prot. cantiere")}</DialogTitle>
          <DialogDescription>{costo.name}</DialogDescription>
        </DialogHeader>
        {dati.isError ? <Button variant="outline" onClick={() => void dati.refetch()}>{t("Riprova")}</Button>
          : !dati.data ? <p className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
          : <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (cambiato && valido && cartella && !salva.isPending) salva.mutate(); }}>
            <div className="space-y-1">
              <Label htmlFor="prot-uscita-cantiere">{t("Cantiere")}</Label>
              <UniformSelect id="prot-uscita-cantiere" className="h-10 w-full rounded-md border px-2" value={cartella} disabled={salva.isPending}
                onChange={e => { setScelta(e.target.value); setNumero(null); }}>
                {!dati.data.cartella && <option value="">—</option>}
                <option value="SG">{t("Spese generali")}</option>
                {dati.data.cantieri.map(c => <option key={c.id} value={c.id}>{[c.protocollo_sigla, c.order_code, c.description].filter(Boolean).join(" · ")}</option>)}
              </UniformSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="prot-uscita-numero">{t("Numero")}</Label>
              <Input id="prot-uscita-numero" inputMode="numeric" value={testo} disabled={salva.isPending} aria-invalid={!valido}
                placeholder={stessa ? undefined : t("Vuoto: il prossimo numero")} onChange={e => setNumero(e.target.value.trim())} />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" disabled={salva.isPending} onClick={onChiudi}>{t("Chiudi")}</Button>
              <Button type="submit" disabled={!cambiato || !valido || !cartella || salva.isPending}>{salva.isPending ? t("Salvo…") : t("Cambia protocollo")}</Button>
            </DialogFooter>
          </form>}
      </DialogContent>
    </Dialog>
  );
}
