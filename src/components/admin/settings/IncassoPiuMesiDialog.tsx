/** Un pagamento solo che copre più mesi: si ripartisce dal mese più vecchio. */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { mesiAperti, ripartisci, type IncassoRegistro, type MeseAperto } from "./contiServizi";
import { eur, meseEsteso, oggiLocale, type ContrattoRiga, type Servizio } from "./formatoServizi";
import type { ClienteRegistro } from "./SchedaClienteServizi";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (nome: string, argomenti: Record<string, unknown>) => (supabase as any).rpc(nome, argomenti);
const chiave = (m: MeseAperto<ContrattoRiga>) => `${m.contratto.id}-${m.periodo}`;

interface Props<T extends ContrattoRiga> {
  cliente: ClienteRegistro<T> | null;
  onClose: () => void;
  incassi: Map<string, IncassoRegistro[]>;
  meseCorrente: string;
  servizi: Map<string, Servizio>;
  onFatto: () => void;
}

export function IncassoPiuMesiDialog<T extends ContrattoRiga>({ cliente, onClose, ...resto }: Props<T>) {
  return (
    <Dialog open={!!cliente} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90vh] gap-3 overflow-y-auto sm:max-w-md">
        {cliente && <Modulo key={cliente.id} cliente={cliente} onClose={onClose} {...resto} />}
      </DialogContent>
    </Dialog>
  );
}

function Modulo<T extends ContrattoRiga>({ cliente, onClose, incassi, meseCorrente, servizi, onFatto }: Props<T> & { cliente: ClienteRegistro<T> }) {
  // Fissati all'apertura: una rilettura a metà non deve spostare le spunte già messe.
  const [aperti] = useState(() => mesiAperti(cliente.righe, incassi, meseCorrente));
  const [scelti, setScelti] = useState(() => new Set(aperti.filter((m) => m.incasso && m.periodo.slice(0, 7) < meseCorrente).map(chiave)));
  const [scritto, setScritto] = useState<string | null>(null);
  const [data, setData] = useState(oggiLocale);
  const mesi = aperti.filter((m) => scelti.has(chiave(m)));
  const totale = Math.round(mesi.reduce((t, m) => t + m.manca, 0) * 100) / 100;
  // Finché non lo si scrive a mano, l'importo è la somma dei mesi spuntati.
  const entrato = scritto === null ? totale : Math.round((Number(scritto) || 0) * 100) / 100;
  const quote = new Map(ripartisci(mesi, entrato).map((q) => [chiave(q.mese), q.importo]));
  const avanza = Math.round((entrato - totale) * 100) / 100;
  const piuServizi = new Set(aperti.map((m) => m.contratto.id)).size > 1;

  const salva = useMutation({
    mutationFn: async () => {
      const righe = ripartisci(mesi, entrato).map(({ mese: m, importo }) => (m.incasso
        ? { billing_id: m.incasso.id, prima: m.incasso.importo_incassato, importo }
        : { service_client_id: m.contratto.id, periodo: m.periodo, dovuto: m.manca, importo }));
      const { data: esito, error } = await rpc("aedix_incassa_mesi", { p_righe: righe, p_data: data });
      if (error) throw error;
      return { quanti: righe.length, ...(esito as { pagamenti: string[]; mesi_nuovi: string[] }) };
    },
    onSuccess: ({ quanti, pagamenti, mesi_nuovi }) => {
      onFatto();
      onClose();
      toast.success(`${eur(entrato)} incassati da ${cliente.nome}, su ${quanti} ${quanti === 1 ? "mese" : "mesi"}`, {
        // Cliccabile anche col popup del cliente aperto, che spegne tutto il resto.
        style: { pointerEvents: "auto" },
        duration: 10_000,
        action: {
          label: "Annulla",
          onClick: () => void (async () => {
            const { error } = await rpc("aedix_annulla_incasso", { p_pagamenti: pagamenti, p_mesi_nuovi: mesi_nuovi });
            if (error) toast.error("Non sono riuscito ad annullare", { description: messaggioErrore(error) });
            onFatto();
          })(),
        },
      });
    },
    onError: (e: unknown) => {
      onFatto();
      const messaggio = messaggioErrore(e);
      // I mesi a schermo non valgono più: riprovare da qui fallirebbe sempre.
      if (messaggio.includes("nel frattempo")) onClose();
      toast.error("Pagamento non salvato", { description: messaggio });
    },
  });

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); salva.mutate(); }}>
      <DialogHeader className="text-left">
        <DialogTitle className="pr-8">Incassa più mesi</DialogTitle>
        <DialogDescription>{cliente.nome}: spunta i mesi coperti dal pagamento. Si parte dal più vecchio.</DialogDescription>
      </DialogHeader>
      <ul className="max-h-[45vh] divide-y overflow-y-auto border-y">
        {aperti.map((m) => {
          const k = chiave(m);
          const quota = quote.get(k) ?? 0;
          return (
            <li key={k}>
              <label className="flex min-h-9 cursor-pointer items-center gap-2.5 py-1 text-sm">
                <Checkbox checked={scelti.has(k)} onCheckedChange={(v) => setScelti((s) => { const n = new Set(s); if (v) n.add(k); else n.delete(k); return n; })} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="inline-block font-medium first-letter:uppercase">{meseEsteso(m.periodo)}</span>
                  {(piuServizi || !m.incasso) && <span className="text-xs text-muted-foreground"> · {[piuServizi && servizi.get(m.contratto.product_line_id)?.nome, !m.incasso && "da registrare"].filter(Boolean).join(" · ")}</span>}
                </span>
                <span className={cn("shrink-0 tabular-nums", scelti.has(k) && quota === m.manca ? "font-semibold text-emerald-700 dark:text-emerald-400" : quota > 0 ? "font-semibold text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>
                  {scelti.has(k) && quota < m.manca ? `${eur(quota)} di ${eur(m.manca)}` : eur(m.manca)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <div className="grid gap-1.5"><Label htmlFor="piu-mesi-importo">Totale entrato €</Label><Input id="piu-mesi-importo" type="number" inputMode="decimal" min={0} step="0.01" value={scritto ?? String(totale)} onChange={(e) => setScritto(e.target.value)} /></div>
        <div className="grid gap-1.5"><Label htmlFor="piu-mesi-data">Data</Label><Input id="piu-mesi-data" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
      </div>
      {!mesi.length && <p className="text-xs text-muted-foreground">Spunta almeno un mese.</p>}
      {avanza > 0 && mesi.length > 0 && <p role="alert" className="text-xs text-orange-800 dark:text-orange-300">Sono {eur(avanza)} in più dei mesi scelti: spunta un altro mese o correggi l'importo.</p>}
      <Button type="submit" className="w-full gap-1.5" disabled={!mesi.length || entrato <= 0 || avanza > 0 || !data || salva.isPending}>
        {salva.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Segna {eur(entrato)} incassati
      </Button>
    </form>
  );
}
