import { ProfiloOperaioEsterno } from "@/components/subappaltatori/ProfiloOperaioEsterno";
/**
 * «I miei operai» della ditta (26/11/2026, piano campo completo, punto 3.2, prima parte).
 * L'elenco degli operai della ditta per ogni cantiere, nella stessa tabella che vede l'ufficio
 * (subappaltatori_operai). Si aggiungono, si correggono, si tolgono dal cantiere (non si cancellano).
 * In cantiere il capo li trova nel controllo ingressi.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { UniformSelect } from "@/components/ui/uniform-select";
import { RIQUADRO } from "@/lib/campo/stileCampo";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Scheda { scheda_id: string; order_id: string | null; cantiere: string }
interface Operaio { id: string; scheda_id: string; nome: string; cognome: string; mansione: string | null; telefono: string | null; attivo: boolean; cantiere: string }
type Rpc = "campo_ditta_schede" | "campo_ditta_operai" | "campo_ditta_operaio_salva";
const db = () => supabase as unknown as {
  rpc: (n: Rpc, a?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export default function SubOperai() {
  const t = useT();
  const { user } = useAuth();
  const qc = useQueryClient();
  const schede = useQuery({
    queryKey: ["ditta-schede", user?.id], enabled: !!user?.id,
    queryFn: async () => { const { data, error } = await db().rpc("campo_ditta_schede"); if (error) throw error; return (data ?? []) as Scheda[]; },
  });
  const operai = useQuery({
    queryKey: ["ditta-operai", user?.id], enabled: !!user?.id,
    queryFn: async () => { const { data, error } = await db().rpc("campo_ditta_operai"); if (error) throw error; return (data ?? []) as Operaio[]; },
  });
  const [cerca,setCerca]=useState("");
  const [soloAttivi,setSoloAttivi]=useState(false);
  const [scheda, setScheda] = useState("");
  const schedaScelta = schede.data?.find(s=>s.scheda_id===scheda)?.scheda_id || (schede.data?.length===1?schede.data[0].scheda_id:"");
  const [nome, setNome] = useState(""); const [cognome, setCognome] = useState(""); const [mansione, setMansione] = useState("");
  const delCantiere = useMemo(() => (operai.data ?? []).filter(o => o.scheda_id === schedaScelta), [operai.data, schedaScelta]);
  const visibili=delCantiere.filter(o=>(!soloAttivi||o.attivo)&&[o.nome,o.cognome,o.mansione].join(" ").toLowerCase().includes(cerca.trim().toLowerCase()));

  const normalizza=(s:string)=>s.trim().replace(/\s+/g," ").toLocaleLowerCase("it");
  const omonimo=delCantiere.find(o=>normalizza(o.nome)===normalizza(nome)&&normalizza(o.cognome)===normalizza(cognome));
  const [confermaOmonimo,setConfermaOmonimo]=useState(false);
  const salva = useMutation({
    mutationFn: async (v: { id: string | null; nome: string; cognome: string; mansione: string | null; telefono: string | null; attivo: boolean }) => {
      const { error } = await db().rpc("campo_ditta_operaio_salva", { p_id: v.id, p_scheda_id: schedaScelta, p_nome: v.nome, p_cognome: v.cognome, p_mansione: v.mansione, p_telefono: v.telefono, p_attivo: v.attivo });
      if (error) throw new Error(error.message);
    },
    onSuccess: (_,v) => { if(!v.id){setNome(""); setCognome(""); setMansione("");setConfermaOmonimo(false);} toast.success(t("Squadra aggiornata")); void qc.invalidateQueries({ queryKey: ["ditta-operai"] }); },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Non sono riuscito a salvare: riprova.")),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-3 pb-24">
      <h1 className="flex items-center gap-2 text-lg font-semibold"><Users className="size-5 text-primary" aria-hidden="true" />{t("I miei operai")}</h1>
      {schede.isError || operai.isError ? <p role="alert" className="text-sm text-destructive">{t("Non riesco a leggere i dati. Riprova tra poco.")}</p>
        : schede.isLoading ? <p className="text-sm text-muted-foreground">{t("Carico…")}</p>
        : !schede.data?.length ? <p className={cn(RIQUADRO, "text-sm text-muted-foreground")}>{t("Chiedi all’ufficio di verificare il collegamento della squadra al tuo account. Trovi i lavori assegnati in Home.")}</p> : (
        <>
          <label className={cn(RIQUADRO, "block space-y-1 text-sm font-medium")}>
            <span>{t("Cantiere")}</span>
            <UniformSelect disabled={salva.isPending} value={schedaScelta} onChange={e => {
              if((nome||cognome||mansione)&&!window.confirm(t("Cambiare cantiere e scartare i dati inseriti?")))return;
              setCerca("");setSoloAttivi(false);setScheda(e.target.value); setNome(""); setCognome("");setMansione("");setConfermaOmonimo(false);
            }} className="h-12 w-full rounded-xl border bg-background px-3 text-base">
              <option value="" disabled>{t("Scegli il cantiere")}</option>
              {schede.data.map(s => <option key={s.scheda_id} value={s.scheda_id}>{s.cantiere || t("Cantiere")}</option>)}
            </UniformSelect>
          </label>
          {schedaScelta&&<><section className={RIQUADRO}>
            <p className="mb-2 text-sm font-medium">{t("Addetti attivi")} · {delCantiere.filter(o=>o.attivo).length}</p>
            {delCantiere.length>0&&<>
              <input type="search" className="min-h-12 w-full rounded-xl border bg-background px-3" aria-label={t("Cerca nome o mansione")} placeholder={t("Cerca nome o mansione")} value={cerca} onChange={e=>setCerca(e.target.value)}/>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={soloAttivi} onChange={e=>setSoloAttivi(e.target.checked)}/>{t("Solo addetti attivi")}</label>
              {!visibili.length&&<p role="status">{t("Nessun addetto con questi filtri")}</p>}
            </>}
            {delCantiere.length === 0 ? <p className="text-sm text-muted-foreground">{t("Nessun operaio su questo cantiere.")}</p> : (
              <ul className="divide-y text-sm">
                {visibili.map(o => (
                  <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className={cn("min-w-0 flex-1", !o.attivo && "text-muted-foreground line-through")} dir="auto">{o.nome} {o.cognome}{o.mansione ? ` · ${o.mansione}` : ""}</span>
                    <button type="button" disabled={salva.isPending} onClick={() => {if(!o.attivo||window.confirm(t("Togli dal cantiere")+" · "+o.nome+" "+o.cognome+"?"))salva.mutate({ ...o, attivo: !o.attivo })}} className="min-h-10 rounded-full border px-3 text-xs font-semibold">
                      {o.attivo ? t("Togli dal cantiere") : t("Rimetti")}
                    </button>
                    {o.attivo && <div className="w-full"><ProfiloOperaioEsterno id={o.id} nome={o.nome+" "+o.cognome} scrive attivo/></div>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={cn(RIQUADRO, "space-y-2")}>
            <p className="text-sm font-semibold">{t("Aggiungi un operaio")}</p>
            <div className="grid grid-cols-2 gap-2">
              <input value={nome} disabled={salva.isPending} aria-label={t("Nome")} onChange={e => {setNome(e.target.value);setConfermaOmonimo(false)}} maxLength={80} placeholder={t("Nome")} className="h-12 rounded-xl border bg-background px-3 text-base" />
              <input value={cognome} disabled={salva.isPending} aria-label={t("Cognome")} onChange={e => {setCognome(e.target.value);setConfermaOmonimo(false)}} maxLength={80} placeholder={t("Cognome")} className="h-12 rounded-xl border bg-background px-3 text-base" />
            </div>
            <input value={mansione} disabled={salva.isPending} aria-label={t("Mansione")} onChange={e => {setMansione(e.target.value);setConfermaOmonimo(false)}} maxLength={80} required placeholder={t("Mansione (obbligatoria)")} className="h-12 w-full rounded-xl border bg-background px-3 text-base" />
            {omonimo&&<label className="block rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              {omonimo.attivo?t("Nome già presente in squadra."):t("Addetto non attivo. Usa Rimetti per riattivarlo.")}
              <span className="mt-2 block"><input type="checkbox" checked={confermaOmonimo} onChange={e=>setConfermaOmonimo(e.target.checked)}/> {t("È una persona diversa")}</span></label>}
            <button type="button" disabled={(!!omonimo&&!confermaOmonimo)||!nome.trim() || !cognome.trim() || !mansione.trim() || salva.isPending}
              onClick={() => salva.mutate({ id: null, nome: nome.trim(), cognome: cognome.trim(), mansione: mansione.trim(), telefono: null, attivo: true })}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-base font-semibold text-primary-foreground disabled:opacity-50">
              {salva.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}{t("Aggiungi")}
            </button>
            <p className="text-xs text-muted-foreground">{t("Idoneità e corsi degli operai caricali nei Documenti della ditta: l'impresa li verifica.")}</p>
          </section></>}
        </>
      )}
    </div>
  );
}
