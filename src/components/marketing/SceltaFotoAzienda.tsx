/**
 * Le foto che l'azienda ha già (25/12/2026): quelle dei cantieri e i render finiti, da usare in un post o in un annuncio.
 * Restituisce il file: chi lo riceve ne fa una copia sua, così l'originale del cantiere resta privato.
 * Le foto di cantiere mostrano case di clienti: prima di usarne una si chiede se si ha il permesso.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImageOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { supabase } from "@/integrations/supabase/client";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

type Fonte = "cantieri" | "render";
interface Foto { id: string; anteprima: string; percorso?: string; url?: string; nome: string; quando: string | null }
const QUANTE = 48;
const BUCKET_CANTIERE = "foto-cantiere";

async function leggiCantieri(companyId: string): Promise<Foto[]> {
  const { data, error } = await supabase.from("foto_cantiere").select("id, storage_path, thumbnail_path, descrizione, taken_at")
    .eq("company_id", companyId).order("taken_at", { ascending: false }).order("id").limit(QUANTE);
  if (error) throw error;
  if (!data?.length) return [];
  const { data: firmate, error: errore } = await supabase.storage.from(BUCKET_CANTIERE).createSignedUrls(data.map((f) => f.thumbnail_path || f.storage_path), 3600);
  if (errore) throw errore;
  return data.map((f, i) => ({ id: f.id, anteprima: firmate?.[i]?.signedUrl ?? "", percorso: f.storage_path, nome: f.descrizione ?? "", quando: f.taken_at })).filter((f) => f.anteprima);
}

async function leggiRender(companyId: string): Promise<Foto[]> {
  const { data, error } = await supabase.from("company_renders_recent").select("id, result_url, result_urls, render_type, created_at")
    .eq("company_id", companyId).eq("status", "completed").order("created_at", { ascending: false }).limit(QUANTE);
  if (error) throw error;
  return (data ?? []).flatMap((r) => { const url = r.result_url ?? r.result_urls?.[0]; return url ? [{ id: String(r.id), anteprima: url, url, nome: r.render_type ?? "", quando: r.created_at }] : []; });
}

async function scarica(f: Foto): Promise<File> {
  let blob: Blob;
  if (f.percorso) {
    const { data, error } = await supabase.storage.from(BUCKET_CANTIERE).download(f.percorso);
    if (error || !data) throw error ?? new Error("vuoto");
    blob = data;
  } else {
    const risposta = await fetch(f.url!);
    if (!risposta.ok) throw new Error(String(risposta.status));
    blob = await risposta.blob();
  }
  const tipo = /^image\//.test(blob.type) ? blob.type : "image/jpeg";
  return new File([blob], `${f.percorso ? "cantiere" : "render"}-${f.id}.${tipo.split("/")[1].replace("jpeg", "jpg")}`, { type: tipo });
}

export function SceltaFotoAzienda({ aperta, onChiudi, companyId, onScegli }: {
  aperta: boolean; onChiudi: () => void; companyId: string | undefined;
  /** Riceve il file già scaricato; finché non ha finito la finestra resta aperta. */
  onScegli: (file: File) => Promise<void> | void;
}) {
  const t = useT();
  const [fonte, setFonte] = useState<Fonte>("cantieri");
  const [scelta, setScelta] = useState<Foto | null>(null);
  const [permesso, setPermesso] = useState(false);
  const [lavoro, setLavoro] = useState(false);
  const foto = useQuery({
    queryKey: ["foto-azienda", fonte, companyId], enabled: aperta && !!companyId, staleTime: 60_000,
    queryFn: () => (fonte === "cantieri" ? leggiCantieri(companyId!) : leggiRender(companyId!)),
  });
  const chiudi = () => { if (lavoro) return; setScelta(null); setPermesso(false); onChiudi(); };
  const usa = async () => {
    if (!scelta) return;
    setLavoro(true);
    try {
      await onScegli(await scarica(scelta));
      setScelta(null); setPermesso(false); onChiudi();
    } catch {
      toast.error(t("La foto non si è aperta"), { description: t("Riprova o scegline un'altra.") });
    } finally { setLavoro(false); }
  };
  const mancaPermesso = fonte === "cantieri" && !!scelta && !permesso;
  return (
    <Dialog open={aperta} onOpenChange={(si) => !si && chiudi()}>
      <DialogContent className="flex max-h-[88dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Scegli una tua foto")}</DialogTitle>
          <DialogDescription>{t("Quelle dei cantieri e i render già fatti. Ne usiamo una copia: l'originale non si tocca.")}</DialogDescription>
        </DialogHeader>
        <VisteElenco valore={fonte} label={t("Da dove")} onCambia={(v) => { setFonte(v); setScelta(null); setPermesso(false); }} className="self-start"
          viste={[{ id: "cantieri", nome: t("Cantieri") }, { id: "render", nome: t("Render") }]} />
        <div className="min-h-40 flex-1 overflow-y-auto">
          {foto.isLoading ? <div role="status" className="grid grid-cols-3 gap-2 sm:grid-cols-5"><span className="sr-only">{t("Carico le foto…")}</span>{Array.from({ length: 10 }, (_, i) => <div key={i} className="aspect-square animate-pulse rounded-lg bg-muted" />)}</div>
            : foto.isError ? <div role="alert" className="flex flex-wrap items-center gap-2 py-8 text-sm">{t("Le foto non si sono caricate.")}<Button size="sm" variant="outline" onClick={() => void foto.refetch()}>{t("Riprova")}</Button></div>
              : !foto.data?.length ? <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><ImageOff aria-hidden="true" className="h-4 w-4" />{fonte === "cantieri" ? t("Non ci sono ancora foto di cantiere.") : t("Non ci sono ancora render finiti.")}</p>
                : <ul className="grid grid-cols-3 gap-2 p-0.5 sm:grid-cols-5">{foto.data.map((f) => {
                  const quando = f.quando ? new Date(f.quando).toLocaleDateString(intlCampo(), { day: "numeric", month: "short", year: "numeric" }) : "";
                  return <li key={f.id}><button type="button" aria-pressed={scelta?.id === f.id} aria-label={[f.nome || t("Foto"), quando].filter(Boolean).join(", ")} onClick={() => { setScelta(f); setPermesso(false); }}
                    className={cn("block w-full overflow-hidden rounded-lg border-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scelta?.id === f.id ? "border-orange-600" : "border-transparent")}>
                    <img src={f.anteprima} alt="" loading="lazy" className="aspect-square w-full bg-muted object-cover" />
                    <span className="block truncate px-1 py-0.5 text-[11px] text-muted-foreground">{quando || f.nome}</span>
                  </button></li>;
                })}</ul>}
        </div>
        {fonte === "cantieri" && scelta && <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={permesso} onCheckedChange={(v) => setPermesso(v === true)} className="mt-0.5" />
          <span>{t("Il cliente è d'accordo a mostrare questa foto, e non si vedono persone, targhe o indirizzi.")}</span>
        </label>}
        <DialogFooter className="items-center gap-2">
          {mancaPermesso && <span className="text-xs text-muted-foreground sm:mr-auto">{t("Prima conferma il permesso del cliente.")}</span>}
          <Button variant="outline" onClick={chiudi} disabled={lavoro}>{t("Annulla")}</Button>
          <Button onClick={() => void usa()} disabled={!scelta || mancaPermesso || lavoro} title={!scelta ? t("Scegli una foto") : undefined}>
            {lavoro && <Loader2 aria-hidden="true" className="animate-spin" />}{t("Usa questa foto")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
