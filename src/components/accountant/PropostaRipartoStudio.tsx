import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useFattureDaRipartire, useProponiRiparto, type FatturaDaRipartire } from "@/hooks/accountant/useAccountantChangeRequests";
import type { AccountantCompanyAccessRow } from "@/hooks/accountant/useAccountantPortalData";
import { confrontaRiparto, controllaRiparto } from "@/lib/commercialista/ripartoProposta";
import { RipartoProposto } from "@/components/accountant/RipartoProposto";
import { cn } from "@/lib/utils";

const campo = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const euro = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const numero = (v: string) => { const n = Number(v.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

/**
 * Lo studio propone come ripartire il costo di una fattura ricevuta sulle commesse.
 * Si vede subito il prima e il dopo; si applica solo quando l'azienda approva.
 */
export function PropostaRipartoStudio({ studioId, aziende, aziendaIniziale }: {
  studioId: string; aziende: AccountantCompanyAccessRow[]; aziendaIniziale: string;
}) {
  const [aziendaId, setAziendaId] = useState(aziendaIniziale || (aziende.length === 1 ? aziende[0].company_id : ""));
  const [cerca, setCerca] = useState("");
  const [fatturaId, setFatturaId] = useState("");
  const [righe, setRighe] = useState<{ order_id: string; importo: string }[]>([{ order_id: "", importo: "" }]);
  const [motivo, setMotivo] = useState("");
  const [errore, setErrore] = useState("");
  const fatture = useFattureDaRipartire(studioId, aziendaId, cerca);
  const commesse = useQuery({
    queryKey: ["accountant", "commesse-riparto", aziendaId],
    enabled: !!aziendaId,
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("id,order_code,description")
        .eq("company_id", aziendaId).is("deleted_at", null).order("created_at", { ascending: false }).limit(200);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
  const invia = useProponiRiparto();
  const fattura: FatturaDaRipartire | undefined = fatture.data?.find((f) => f.id === fatturaId);
  const codici = useMemo(() => new Map((commesse.data ?? []).map((c) => [c.id, c.order_code ?? c.description.slice(0, 40)])), [commesse.data]);
  const quote = righe.filter((r) => r.order_id).map((r) => ({ order_id: r.order_id, commessa: codici.get(r.order_id) ?? null, importo: numero(r.importo) }));
  const controllo = controllaRiparto(fattura?.imponibile ?? 0, righe.map((r) => ({ order_id: r.order_id, importo: r.importo ? numero(r.importo) : null })));
  const uguale = !!fattura && confrontaRiparto(fattura.quote, quote).every((r) => r.differenza === 0);
  const cambia = (i: number, v: Partial<{ order_id: string; importo: string }>) => setRighe((rs) => rs.map((r, j) => (j === i ? { ...r, ...v } : r)));

  if (!aziende.length) return <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Per proporre un riparto serve una delega attiva «Con approvazione».</p>;
  return (
    <form className="space-y-4 rounded-xl border bg-card p-4" onSubmit={async (e) => {
      e.preventDefault();
      if (!fattura || !controllo.pronto || uguale) return;
      setErrore("");
      try {
        await invia.mutateAsync({ studioId, fatturaId: fattura.id, quote: quote.map(({ order_id, importo }) => ({ order_id, importo })), motivo });
        setFatturaId(""); setRighe([{ order_id: "", importo: "" }]); setMotivo("");
      } catch (err) { setErrore(err instanceof Error ? err.message : "Impossibile inviare il riparto."); }
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Azienda
          <select className={campo} value={aziendaId} required onChange={(e) => { setAziendaId(e.target.value); setFatturaId(""); setRighe([{ order_id: "", importo: "" }]); }}>
            <option value="">Scegli l’azienda</option>
            {aziende.map((a) => <option key={a.id} value={a.company_id}>{a.company?.name ?? "Azienda"}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">Cerca fattura
          <input className={campo} value={cerca} maxLength={60} placeholder="Numero o fornitore" disabled={!aziendaId} onChange={(e) => setCerca(e.target.value)} />
        </label>
      </div>

      {aziendaId && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Fattura ricevuta</legend>
          {fatture.isError && <p role="alert" className="text-sm text-destructive">Impossibile leggere le fatture. <Button type="button" variant="ghost" size="sm" onClick={() => void fatture.refetch()}>Riprova</Button></p>}
          {fatture.isLoading && <p role="status" className="text-sm text-muted-foreground">Caricamento fatture…</p>}
          {fatture.data?.length === 0 && <p className="text-sm text-muted-foreground">Nessuna fattura ricevuta{cerca ? " con questa ricerca" : ""}.</p>}
          <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
            {fatture.data?.map((f) => {
              const motivoBlocco = f.bloccata ?? (f.in_attesa ? "C’è già un riparto in attesa" : null);
              return (
                <li key={f.id}>
                  <label className={cn("flex items-start gap-3 px-3 py-2 text-sm", motivoBlocco ? "text-muted-foreground" : "cursor-pointer hover:bg-muted/50", fatturaId === f.id && "bg-primary/5")}>
                    <input type="radio" name="fattura" className="mt-1" disabled={!!motivoBlocco} checked={fatturaId === f.id}
                      onChange={() => { setFatturaId(f.id); setRighe(f.quote.length ? f.quote.map((q) => ({ order_id: q.order_id, importo: String(q.importo).replace(".", ",") })) : [{ order_id: "", importo: "" }]); }} />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{f.numero ?? "Senza numero"}</span> · {f.fornitore ?? "Fornitore"}
                      <span className="block text-xs text-muted-foreground">
                        {f.data ? new Date(f.data).toLocaleDateString("it-IT") : "—"} · {f.quote.length ? f.quote.map((q) => q.commessa).join(", ") : "nessuna commessa"}
                        {motivoBlocco && ` · ${motivoBlocco}`}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">{euro(f.imponibile)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      {fattura && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Commesse e importi</legend>
          {commesse.isError && <p role="alert" className="text-sm text-destructive">Impossibile leggere le commesse.</p>}
          {righe.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-center gap-2">
              <select aria-label={`Commessa ${i + 1}`} className={campo} value={r.order_id} onChange={(e) => cambia(i, { order_id: e.target.value })}>
                <option value="">Scegli la commessa</option>
                {commesse.data?.map((c) => <option key={c.id} value={c.id}>{c.order_code ?? c.description.slice(0, 60)}</option>)}
              </select>
              <input aria-label={`Importo commessa ${i + 1}`} inputMode="decimal" className={cn(campo, "text-right tabular-nums")} value={r.importo} placeholder="0,00"
                onChange={(e) => cambia(i, { importo: e.target.value })} />
              <Button type="button" size="icon" variant="ghost" className="size-9" aria-label={`Togli commessa ${i + 1}`} disabled={righe.length === 1}
                onClick={() => setRighe((rs) => rs.filter((_, j) => j !== i))}><Trash2 aria-hidden="true" className="size-4" /></Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={righe.length >= 20} onClick={() => setRighe((rs) => [...rs, { order_id: "", importo: "" }])}>
              <Plus aria-hidden="true" className="size-3.5" /> Aggiungi commessa
            </Button>
            <span className="tabular-nums">
              Ripartiti {euro(controllo.totale)} su {euro(fattura.imponibile)}
              {controllo.residuo > 0 && <span className="text-muted-foreground"> · {euro(controllo.residuo)} restano senza commessa</span>}
            </span>
          </div>
          {quote.length > 0 && <RipartoProposto payload={{ fattura: fattura.numero, fornitore: fattura.fornitore, imponibile: fattura.imponibile, prima: { quote: fattura.quote }, quote }} />}
          {!controllo.pronto && righe.some((x) => x.order_id || x.importo) && <ul role="alert" className="text-sm text-destructive">{controllo.errori.map((m) => <li key={m}>{m}</li>)}</ul>}
          {uguale && controllo.pronto && <p className="text-sm text-muted-foreground">È uguale al riparto di oggi: non c’è niente da proporre.</p>}
          <label className="block space-y-1 text-sm font-medium">Motivazione (facoltativa)
            <Textarea rows={2} value={motivo} maxLength={1000} onChange={(e) => setMotivo(e.target.value)} />
          </label>
        </fieldset>
      )}
      {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={invia.isPending || !fattura || !controllo.pronto || uguale}>Invia per approvazione</Button>
        <span className="text-xs text-muted-foreground">Si applica solo quando l’azienda approva. La fattura non cambia.</span>
      </div>
    </form>
  );
}
