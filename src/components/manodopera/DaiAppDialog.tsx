/**
 * «Dai l'app» a più persone (22/12/2026): si sceglie a chi, si scrive il cellulare di chi non ce l'ha e si preparano i
 * link, uno per persona. A mandarli è sempre l'ufficio, dalla finestra dei link.
 */
import { useMemo, useState } from "react";
import { Loader2, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { LinkAccessoDialog } from "@/components/manodopera/LinkAccessoDialog";
import { useAggiornaSchede } from "@/hooks/useAggiornaSchede";
import { useLinkInAttesa } from "@/hooks/useOperai";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cellulareValido, stessoCellulare } from "@/lib/personale/cellulare";

export interface PersonaSenzaApp { id: string; employee_id: string; nome: string; mansione?: string | null; telefono?: string | null; updated_at?: string | null }

export function DaiAppDialog({ persone, altre = 0, onClose }: {
  persone: PersonaSenzaApp[];
  /** Persone senza accesso che non lavorano in cantiere: l'app non è per loro. */
  altre?: number;
  onClose: () => void;
}) {
  const t = useT();
  const salva = useAggiornaSchede();
  const attesa = useLinkInAttesa();
  const [numeri, setNumeri] = useState<Record<string, string>>({});
  /** Le scelte fatte a mano; per gli altri vale la proposta. */
  const [mano, setMano] = useState<Record<string, boolean>>({});
  const [attivo, setAttivo] = useState<string | null>(null);
  const [rifiutate, setRifiutate] = useState<Record<string, string>>({});
  const [pronti, setPronti] = useState<{ ids: string[]; telefoni: Record<string, string> } | null>(null);

  const numeroDi = (p: PersonaSenzaApp) => p.telefono?.trim() || numeri[p.id]?.trim() || "";
  const storto = (p: PersonaSenzaApp) => !p.telefono?.trim() && !!numeri[p.id]?.trim() && !cellulareValido(numeri[p.id]);
  // Di serie: chi ha il numero e non ha già un link in tasca. Rifarlo annullerebbe quello che ha ricevuto.
  const scelto = (p: PersonaSenzaApp) => mano[p.id] ?? (!!numeroDi(p) && !storto(p) && !attesa.data?.has(p.employee_id));
  const presi = persone.filter(scelto);
  const daCorreggere = presi.filter(storto).length;
  const tutti = persone.length > 0 && presi.length === persone.length;
  const ordinate = useMemo(() => [...persone].sort((a, b) => a.nome.localeCompare(b.nome, "it")), [persone]);
  const giorno = (iso: string) => new Date(iso).toLocaleDateString(intlCampo(), { day: "numeric", month: "short" });

  const prepara = async () => {
    if (!presi.length || daCorreggere || salva.isPending) return;
    const nuovi = presi.filter((p) => !p.telefono?.trim() && numeri[p.id]?.trim());
    if (nuovi.length) {
      try {
        const { errori } = await salva.mutateAsync(nuovi.map((p) => ({ profilo: { id: p.id, updated_at: p.updated_at ?? "" }, dati: { telefono: numeri[p.id].trim() } })));
        setRifiutate(errori);
        if (Object.keys(errori).length) { toast.error(t("{n} schede non salvate: il motivo è accanto al nome.", { n: Object.keys(errori).length })); return; }
      } catch { toast.error(t("Non sono riuscito a salvare. Riprova tra qualche secondo.")); return; }
    }
    setPronti({ ids: presi.map((p) => p.employee_id), telefoni: Object.fromEntries(presi.filter(numeroDi).map((p) => [p.employee_id, numeroDi(p)])) });
  };

  if (pronti) return <LinkAccessoDialog aperto onAperto={(v) => { if (!v) onClose(); }} employeeIds={pronti.ids} telefoni={pronti.telefoni} />;
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !salva.isPending) onClose(); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-3 overflow-hidden max-sm:h-[100dvh] max-sm:max-h-none sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Dai l'app di cantiere")}</DialogTitle>
          <DialogDescription>{t("Scegli a chi. Nasce un link per persona, che poi mandi tu su WhatsApp.")}</DialogDescription>
        </DialogHeader>
        {attesa.isLoading ? <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("Caricamento...")}</p>
          : persone.length === 0 ? <p role="status" className="py-6 text-center text-sm text-muted-foreground">{t("Chi lavora in cantiere ha già l'app.")}</p> : <>
            {persone.length > 1 && <Button type="button" size="sm" variant="ghost" className="h-8 self-start px-2" disabled={salva.isPending}
              onClick={() => setMano(Object.fromEntries(persone.map((p) => [p.id, !tutti])))}>{tutti ? t("Togli tutti") : t("Scegli tutti")}</Button>}
            <ul className="-mx-1 min-h-0 flex-1 divide-y overflow-y-auto px-1">
              {ordinate.map((p) => {
                const mandato = attesa.data?.get(p.employee_id);
                const sbagliato = storto(p) && attivo !== p.id;
                const doppio = !p.telefono?.trim() && !sbagliato && persone.some((x) => x.id !== p.id && stessoCellulare(numeroDi(x), numeri[p.id]));
                return (
                  <li key={p.id} className="flex items-center gap-3 py-2">
                    <Checkbox aria-label={p.nome} checked={scelto(p)} disabled={salva.isPending} onCheckedChange={(v) => setMano((m) => ({ ...m, [p.id]: v === true }))} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium leading-tight">{p.nome}</p>
                      {p.mansione && <p className="truncate text-xs text-muted-foreground">{p.mansione}</p>}
                      {mandato && <p className="text-xs text-amber-800">{t("Ha un link del {data} non ancora aperto: rifarlo annulla quello.", { data: giorno(mandato) })}</p>}
                      {rifiutate[p.id] && <p role="alert" className="text-xs text-destructive">{t(rifiutate[p.id])}</p>}
                    </div>
                    {p.telefono?.trim() ? <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{p.telefono}</span> : (
                      <div className="w-40 shrink-0">
                        <Input type="tel" inputMode="tel" autoComplete="off" className="h-9" placeholder={t("Cellulare")} aria-label={`${t("Cellulare")} — ${p.nome}`}
                          disabled={salva.isPending} value={numeri[p.id] ?? ""} aria-invalid={sbagliato} onFocus={() => setAttivo(p.id)} onBlur={() => setAttivo(null)}
                          onChange={(e) => setNumeri((n) => ({ ...n, [p.id]: e.target.value }))} />
                        {sbagliato ? <p role="alert" className="mt-0.5 text-xs text-destructive">{t("Il cellulare non torna: controllalo.")}</p>
                          : doppio && <p className="mt-0.5 text-xs text-amber-800">{t("Questo numero è già di un'altra persona.")}</p>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>}
        {altre > 0 && <p className="text-xs text-muted-foreground">{altre === 1
          ? t("Un'altra persona è senza accesso ma non è segnata in cantiere: l'app si accende dalla sua scheda.")
          : t("Altre {n} persone sono senza accesso ma non sono segnate in cantiere: l'app si accende dalla loro scheda.", { n: altre })}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          {daCorreggere > 0 && <p className="mr-auto text-xs text-destructive">{t("{n} da correggere", { n: daCorreggere })}</p>}
          <Button type="button" variant="outline" disabled={salva.isPending} onClick={onClose}>{t("Chiudi finestra")}</Button>
          <Button type="button" className="gap-2" disabled={!presi.length || daCorreggere > 0 || salva.isPending || attesa.isLoading} onClick={() => void prepara()}>
            {salva.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Smartphone className="h-4 w-4" aria-hidden="true" />}
            {presi.length && !attesa.isLoading ? t("Prepara i link ({n})", { n: presi.length }) : t("Prepara i link")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
