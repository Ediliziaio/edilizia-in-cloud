import {useBattitoCentralino} from "@/hooks/useOperatorePresenza";
/**
 * SchedaPassaggioChiamata — quello che l'operatore legge mentre gli squilla.
 *
 * Serve perché con Telnyx mancano due cose che sembrerebbero ovvie:
 *   - l'assistente NON può riassumere a voce al collega prima di passargli il
 *     cliente (è una funzione riservata a Twilio);
 *   - sul display appare il NOSTRO numero, non quello del cliente.
 *
 * Senza questa scheda l'operatore risponderebbe alla cieca a un numero che
 * conosce già. Con la scheda legge in due secondi quello che il collega gli
 * direbbe in venti, e il cliente non resta in attesa.
 *
 * Sta montata nel guscio dell'area azienda: la chiamata arriva mentre lavori,
 * non mentre guardi la pagina del centralino.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { PhoneIncoming, PhoneOff, User, X } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Passaggio {
  id: string;
  company_id?:string;
  nome_cliente: string | null;
  telefono_cliente: string | null;
  riassunto: string | null;
  creato_il: string;
  stato?:string;
  chiuso_il?:string|null;
  contesto_ai?:HandoffContext|null;
}

type HandoffContext={attempt?:number;ticket_owner?:boolean;provider?:string;identity_verified?:boolean;ticket?:{id:string;reference:string;subject:string;status:string}|null;next_step?:string};
export function FishHandoffDetails({context}:{context:HandoffContext}){
  const t = useT();return <div className="space-y-2 rounded border border-emerald-200 bg-emerald-50/50 p-3 text-xs"><p className="font-medium">{context.attempt===2 && <span className="block">Secondo tentativo autorizzato</span>}{context.ticket_owner && <span className="block">Sei il responsabile della pratica</span>}{context.identity_verified?t("Nome e indirizzo verificati"):t("Identità da verificare con il cliente")}</p>{context.identity_verified && context.ticket && <Link className="block underline" to={`/azienda/assistenza/${context.ticket.id}`}>{context.ticket.reference} · {context.ticket.subject}</Link>}{context.next_step && <p><b>{t("Prossimo passo:")}</b> {context.next_step}</p>}</div>;}

/** Da quanto sta squillando, in parole. */
function daQuanto(iso: string, t: ReturnType<typeof useT>): string {
  const secondi = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (secondi < 60) return t("{n} secondi fa", { n: secondi });
  const minuti = Math.round(secondi / 60);
  return minuti === 1 ? t("un minuto fa") : t("{n} minuti fa", { n: minuti });
}

export function SchedaPassaggioChiamata() {
  useBattitoCentralino();
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  if (!companyId || !user?.id) return null;
  return <SchedaOperatore key={companyId+":"+user.id} companyId={companyId} userId={user.id}/>;
}

function SchedaOperatore({companyId,userId}:{companyId:string;userId:string}) {
  const t=useT();
  const [passaggio, setPassaggio] = useState<Passaggio | null>(null);
  const [errore,setErrore]=useState("");
  const [, forzaRedraw] = useState(0);

  // Carica un eventuale passaggio già in attesa (es. pagina ricaricata mentre
  // il telefono squillava) e poi resta in ascolto.
  useEffect(() => {

    let attivo = true;

    const carica = async () => {
      const { data } = await supabase
        .from("passaggi_chiamata")
        .select("id, company_id, nome_cliente, telefono_cliente, riassunto, creato_il, stato, chiuso_il, contesto_ai")
        .eq("company_id", companyId)
        .eq("operatore_id", userId)
        .in("stato", ["in_attesa","risposto"]).is("chiuso_il",null)
        .order("creato_il", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (attivo && data) setPassaggio(current=>current??data as Passaggio);
    };
    carica();

    const canale = supabase
      .channel(`passaggi-${companyId}-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "passaggi_chiamata",
          filter: `operatore_id=eq.${userId}`,
        },
        (payload) => {
          const riga = payload.new as Passaggio & { stato?: string };
          if(riga.company_id!==companyId)return;
          if (["in_attesa","risposto"].includes(riga.stato || "") && !riga.chiuso_il)setPassaggio(riga);else setPassaggio(current=>current?.id===riga.id?null:current);
        },
      )
      .subscribe();

    return () => {
      attivo = false;
      supabase.removeChannel(canale);
    };
  }, [companyId, userId]);

  // Il "da quanto" deve avanzare da solo: una scheda ferma su "0 secondi fa"
  // non dice se il telefono sta squillando adesso o da un minuto.
  useEffect(() => {
    if (!passaggio) return;
    const id = window.setInterval(() => forzaRedraw((n) => n + 1), 10_000);
    return () => window.clearInterval(id);
  }, [passaggio]);

  const chiudi = async (stato: "risposto" | "persa" | "terminata") => {
    if (!passaggio) return;
    const id = passaggio.id;
    setErrore("");
    if(passaggio.contesto_ai?.provider==="fish_audio"){
      const {error}=await supabase.rpc("fish_operator_handoff_status" as never,{p_company:companyId,p_handoff:id,p_action:stato==="risposto"?"answer":stato==="terminata"?"finish":"missed"} as never);
      if(error){setErrore(t("Non riesco a salvare lo stato. Riprova."));return;}
      setPassaggio(current=>current?.id!==id?current:stato==="risposto"?{...current,stato:"risposto"}:null);
      return;
    }
    setPassaggio(null);
    const { error } = await supabase
      .from("passaggi_chiamata")
      .update({ stato:stato==="terminata"?"risposto":stato, chiuso_il: new Date().toISOString() })
      .eq("id", id);
    if (error) console.error("[passaggio] chiusura fallita:", error.message);
  };

  if (!passaggio) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[60] w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-orange-300 bg-background shadow-xl"
      role="alert"
      aria-live="assertive"
    >
      <div className="flex items-start gap-3 border-b bg-orange-50 px-4 py-3 dark:bg-orange-950/30">
        <PhoneIncoming className="mt-0.5 h-5 w-5 shrink-0 animate-pulse text-orange-600" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight">{passaggio.contesto_ai?.provider==="fish_audio" && passaggio.stato==="risposto"?t("Chiamata in corso"):t("Ti stanno passando una chiamata")}</p>
          <p className="text-xs text-muted-foreground">{daQuanto(passaggio.creato_il, t)}</p>
        </div>
        {passaggio.contesto_ai?.provider!=="fish_audio" && <button
          onClick={() => chiudi("persa")}
          className="rounded p-1 text-muted-foreground hover:bg-muted"
          aria-label={t("Chiudi la scheda")}
        >
          <X className="h-4 w-4" />
        </button>}
      </div>

      <div className="space-y-3 px-4 py-3">
        <div className="flex items-center gap-2">
          <User className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{passaggio.nome_cliente || t("Cliente")}</p>
            {passaggio.telefono_cliente && (
              <a href={`tel:${passaggio.telefono_cliente}`} className="text-xs text-muted-foreground hover:underline">
                {passaggio.telefono_cliente}
              </a>
            )}
          </div>
        </div>

        {passaggio.riassunto && (
          <div className="rounded border bg-muted/40 p-2.5">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t("Cosa ha detto")}
            </p>
            <p className="whitespace-pre-wrap text-sm leading-snug">{passaggio.riassunto}</p>
          </div>
        )}

        {passaggio.contesto_ai?.provider==="fish_audio" && <FishHandoffDetails context={passaggio.contesto_ai}/>}
        {errore && <p role="alert" className="text-xs text-destructive">{errore}</p>}
        {passaggio.contesto_ai?.provider==="fish_audio" && passaggio.stato==="risposto"?<div><p className="mb-2 text-xs text-muted-foreground">{t("Il collega resta occupato. Segna la fine quando hai concluso la telefonata.")}</p><Button size="sm" className="w-full" onClick={()=>chiudi("terminata")}>{t("Ho terminato la chiamata")}</Button></div>:<div className="flex gap-2">
          <Button size="sm" className="flex-1" onClick={() => chiudi("risposto")}>
            {t("Ho risposto")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => chiudi("persa")}>
            <PhoneOff className="mr-1.5 h-3.5 w-3.5" />
            {t("Persa")}
          </Button>
        </div>}
      </div>
    </div>
  );
}
