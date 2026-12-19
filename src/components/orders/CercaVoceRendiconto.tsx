/**
 * Cerca una voce per il rendiconto giornaliero (27/11/2026): prima il listino del COMMITTENTE
 * (anche le voci non collegate al generale), poi il listino generale con la regola dei prezzi di sempre.
 * Le voci del generale già comprese fra quelle del committente non si ripetono.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { etichettaPrezzo, type VoceListino } from "@/lib/campo/prezzoVoceRapportino";
import { COLORE_FONTE } from "@/components/orders/CercaNelListino";
import { listinoCommittente, unisciVoci, type VoceListinoCommittente } from "@/lib/rendiconti/rendicontiGiornalieri";
import { sezioneDelTipo } from "@/lib/appalto/sezioniListino";

const rpc = (f: string, a: object) =>
  (supabase as unknown as { rpc: (f: string, a: object) => Promise<{ data: unknown; error: Error | null }> }).rpc(f, a);

export function CercaVoceRendiconto({ orderId, data, conProdotti, onScegliCommittente, onScegliGenerale }: {
  orderId: string; data: string; conProdotti: boolean;
  onScegliCommittente: (v: VoceListinoCommittente) => void;
  onScegliGenerale: (v: VoceListino) => void;
}) {
  const tr = useT();
  const [confronto, setConfronto] = useState<{ id: string; ordine: string; giorno: string } | null>(null);
  const [testo, setTesto] = useState("");
  const [cercato, setCercato] = useState("");
  useEffect(() => { const t = setTimeout(() => setCercato(testo.trim()), 250); return () => clearTimeout(t); }, [testo]);
  const attiva = cercato.length >= 2 && cercato === testo.trim();
  const committente = useQuery({
    queryKey: ["rendiconto-voci-committente", orderId, data, cercato],
    enabled: attiva, retry: false, staleTime: 30_000,
    queryFn: () => listinoCommittente(orderId, data, cercato),
  });
  const generale = useQuery({
    queryKey: ["rendiconto-voci-generale", orderId, data, conProdotti, cercato],
    enabled: attiva, retry: false, staleTime: 30_000,
    queryFn: async () => {
      const { data: d, error } = await rpc("commessa_listino_cerca", {
        p_order_id: orderId, p_data: data || null, p_testo: cercato, p_limite: 20, ...(conProdotti ? { p_con_prodotti: true } : {}),
      });
      if (error) throw error;
      return (Array.isArray(d) ? d : []) as VoceListino[];
    },
  });
  const { committente: dalCommittente, generale: dalGenerale } = unisciVoci(committente.data ?? [], generale.data ?? []);
  const caricando = committente.fetchStatus !== "idle" || generale.fetchStatus !== "idle";
  const errore = generale.error ?? committente.error;
  // Il codice identifica una possibile tariffa, non autorizza da solo a sostituire il prezzo.
  const prodotto = conProdotti && confronto?.ordine === orderId && confronto.giorno === data
    ? dalGenerale.find(v => v.origine === "prodotto" && v.articolo_id === confronto.id) : undefined;
  const codice = prodotto?.codice?.trim() ?? "";
  const verifica = useQuery({
    queryKey: ["rendiconto-voci-committente", orderId, data, codice],
    enabled: attiva && !!codice && !errore, retry: false, staleTime: 30_000,
    queryFn: () => listinoCommittente(orderId, data, codice),
  });
  const chiudi = () => { setConfronto(null); setTesto(""); setCercato(""); };
  if (attiva && prodotto && codice && !errore) {
    const esatte = (verifica.data ?? []).filter(v => v.tipo === "materiale" && v.codice?.trim() === codice);
    const pronte = !caricando && verifica.fetchStatus === "idle" && verifica.isSuccess;
    return (
      <div className="space-y-2 rounded-md border p-3 text-sm">
        <div className="flex items-start justify-between gap-2">
          <strong>{codice} · {prodotto.descrizione}</strong>
          <button type="button" className="underline" onClick={() => setConfronto(null)}>{tr("Indietro")}</button>
        </div>
        {verifica.isError ? <div role="alert">{tr("Ricerca non riuscita")} <button type="button" className="underline"
          onClick={() => void verifica.refetch()}>{tr("Riprova")}</button></div>
          : !pronte && <p role="status">{tr("Cerco nel listino…")}</p>}
        {pronte && <>
          {esatte.length === 0 && <p className="text-muted-foreground">{tr("Nessuna tariffa materiale trovata con questo codice.")}</p>}
          {esatte.map(v => {
            const compatibile = !!v.unita?.trim() && v.unita.trim().toLowerCase() === prodotto.unita?.trim().toLowerCase();
            return <button type="button" key={v.appalto_tariffa_id} disabled={!compatibile || v.prezzo == null}
              className="block w-full rounded border p-2 text-left hover:bg-muted disabled:opacity-70"
              onClick={() => { onScegliCommittente(v); chiudi(); }}>
              <span className="block font-medium">{v.fonte === "cantiere" ? tr("Prezzo di cantiere") : tr("Listino del committente")}</span>
              {v.descrizione} · {v.prezzo == null ? "—" : formatCurrency(Number(v.prezzo))}/{v.unita}
              {!compatibile && <span className="block text-amber-800">{tr("Unità diverse. Verifica la quantità prima di scegliere la voce dal listino.")}</span>}
            </button>;
          })}
          <button type="button" className="block w-full rounded border p-2 text-left hover:bg-muted"
            onClick={() => { onScegliGenerale(prodotto); chiudi(); }}>
            {tr("Listino prodotti")} · {prodotto.prezzo == null ? tr("Prezzo da definire") : formatCurrency(Number(prodotto.prezzo)) + "/" + prodotto.unita}
          </button>
        </>}
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-muted-foreground" />
        <Input aria-label={tr("Cerca nel listino")} placeholder={tr("Cerca nel listino: codice, descrizione, categoria")} className="h-8 pl-7 text-[13px]"
          value={testo} onChange={(e) => { setConfronto(null); setTesto(e.target.value); }} />
      </div>
      {attiva && (
        <ul aria-label={tr("Voci del listino")} className="max-h-56 divide-y overflow-y-auto rounded-md border bg-background">
          {errore && <li className="px-2 py-1.5 text-xs text-destructive">{errore instanceof Error ? errore.message : tr("Ricerca non riuscita")}</li>}
          {!errore && !caricando && dalCommittente.length + dalGenerale.length === 0 && (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">{tr("Nessuna voce del listino con «{testo}»", { testo: cercato })}</li>
          )}
          {!errore && caricando && <li role="status" className="p-2 text-sm">{tr("Cerco nel listino…")}</li>}
          {errore && <li><button type="button" className="p-2 text-sm underline" onClick={() => {
            if (committente.error) void committente.refetch();
            if (generale.error) void generale.refetch();
          }}>{tr("Riprova")}</button></li>}
          {!errore && !caricando && dalCommittente.map((v) => (
            <li key={`c-${v.appalto_tariffa_id}`}>
              <button type="button" onClick={() => { onScegliCommittente(v); chiudi(); }}
                className="tap-compact grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 px-2 py-1.5 text-left hover:bg-muted/50">
                <span className="min-w-0 truncate text-[13px] font-medium">{v.codice ? <span className="mr-1 font-mono text-xs text-muted-foreground">{v.codice}</span> : null}{v.descrizione}</span>
                <span className="text-right text-[13px] tabular-nums">{v.prezzo == null ? "—" : `${formatCurrency(Number(v.prezzo))}/${v.unita}`}</span>
                {/* La sezione del listino del committente (29/11/2026): così «Scavo» a nolo non si
                    confonde con «Scavo» a lavorazione. */}
                <span className="truncate text-[11px] text-muted-foreground">
                  {[v.tipo ? tr(sezioneDelTipo(v.tipo).titolo) : "", v.collegata ? "" : tr("non collegata al listino generale")].filter(Boolean).join(" · ")}
                </span>
                <span className="text-right text-[11px] text-blue-800">{v.fonte === "cantiere" ? tr("Prezzo di cantiere") : tr("listino committente")}</span>
              </button>
            </li>
          ))}
          {!errore && !caricando && dalGenerale.map((v) => (
            <li key={v.tariffa_id ?? `prodotto-${v.articolo_id}`}>
              <button type="button" onClick={() => {
                if (conProdotti && v.origine === "prodotto" && v.articolo_id && v.codice?.trim()) {
                  setConfronto({ id: v.articolo_id, ordine: orderId, giorno: data });
                } else { onScegliGenerale(v); chiudi(); }
              }}
                className="tap-compact grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 px-2 py-1.5 text-left hover:bg-muted/50">
                <span className="min-w-0 truncate text-[13px] font-medium">{v.codice ? <span className="mr-1 font-mono text-xs text-muted-foreground">{v.codice}</span> : null}{v.descrizione}</span>
                <span className="text-right text-[13px] tabular-nums">{"prezzo" in v ? (v.prezzo == null ? "—" : `${formatCurrency(Number(v.prezzo))}/${v.unita}`) : v.unita}</span>
                <span className="truncate text-[11px] text-muted-foreground">{v.origine === "prodotto" ? `${tr("Prodotto")} · ` : ""}{v.categoria ?? ""}</span>
                <span className={`text-right text-[11px] ${COLORE_FONTE[v.fonte]}`}>{etichettaPrezzo(v.fonte).replace("Prezzo applicato: ", "")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
