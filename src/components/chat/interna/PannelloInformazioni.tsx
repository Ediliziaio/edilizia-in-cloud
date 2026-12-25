/** Le informazioni di una conversazione: commessa collegata, persone, file condivisi, messaggi fissati. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ChevronRight, HardHat, Pin, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DocumentoChat, FotoChat } from "./AllegatoMessaggio";
import { AvatarPersona } from "./AvatarChat";
import { eImmagine, eSilvio, profileName, testoInRiga, type Channel, type ChannelMember, type CommessaCollegata, type Message, type Profile } from "./tipi";

const FILE_MAX = 60;
const PRIMI = 9;

export function PannelloInformazioni({ canale, membri, profili, io, commessa, percorsoCommessa, fissata, onFissa, onAggiungi, onVai, onScriviA }: {
  canale: Channel;
  membri: ChannelMember[];
  profili: Map<string, Profile>;
  io?: string;
  commessa?: CommessaCollegata;
  percorsoCommessa: string | null;
  fissata: boolean;
  onFissa: () => void;
  /** Assente quando chi guarda non può aggiungere persone. */
  onAggiungi?: () => void;
  onVai: (m: Pick<Message, "id" | "created_at">) => void;
  onScriviA?: (id: string) => void;
}) {
  const t = useT();
  const [tutti, setTutti] = useState(false);
  const file = useQuery({
    // Sotto la chiave dei messaggi: quando ne arriva uno si aggiorna anche questa.
    queryKey: ["internal-chat-messages", canale.id, "condivisi"],
    queryFn: async () => {
      const { data, error } = await supabase.from("internal_chat_messages")
        .select("id, sender_id, created_at, attachment_url, attachment_name")
        .eq("channel_id", canale.id).not("attachment_url", "is", null)
        .order("created_at", { ascending: false }).limit(FILE_MAX);
      if (error) throw error;
      return data;
    },
  });
  const fissati = useQuery({
    queryKey: ["internal-chat-messages", canale.id, "fissati"],
    queryFn: async () => {
      const { data, error } = await supabase.from("internal_chat_messages")
        .select("id, sender_id, created_at, content, attachment_name")
        .eq("channel_id", canale.id).eq("is_pinned", true)
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return data;
    },
  });
  const foto = (file.data ?? []).filter((m) => eImmagine(m.attachment_name));
  const documenti = (file.data ?? []).filter((m) => !eImmagine(m.attachment_name));
  const persone = membri.filter((m) => !eSilvio(m.user_id)).map((m) => ({ ...m, profilo: profili.get(m.user_id) }))
    .sort((a, b) => Number(b.user_id === io) - Number(a.user_id === io) || profileName(a.profilo).localeCompare(profileName(b.profilo)));
  const quanti = tutti ? Infinity : PRIMI;

  return (
    <div className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain">
      {commessa && percorsoCommessa && (
        <Sezione titolo={t("Commessa")}>
          <Link to={percorsoCommessa} aria-label={t("Apri la commessa")} className="flex items-center gap-2.5 rounded-lg p-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <HardHat className="h-5 w-5 shrink-0 text-orange-700" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm font-medium">{commessa.description || commessa.order_code}</span>
              <span className="block truncate text-xs text-muted-foreground">{[commessa.description ? commessa.order_code : null, commessa.client_name].filter(Boolean).join(" · ")}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" />
          </Link>
        </Sezione>
      )}

      {canale.description && !canale.is_dm && <Sezione titolo={t("Descrizione")}><p className="px-2 pb-1 text-sm">{canale.description}</p></Sezione>}

      <Sezione titolo={t("Persone")} numero={persone.length}
        azione={onAggiungi && <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2" onClick={onAggiungi}><UserPlus className="h-4 w-4" />{t("Aggiungi persone")}</Button>}>
        <ul>
          {persone.map((p) => {
            const nome = t(profileName(p.profilo));
            const sotto = p.profilo?.roles?.includes("subcontractor") ? t("Ditta esterna") : ["admin", "owner"].includes(p.role) && !canale.is_dm ? t("Amministratore") : null;
            const dentro = <>
              <AvatarPersona profilo={p.profilo} id={p.user_id} />
              <span className="min-w-0 flex-1 text-left"><span className="block truncate text-sm">{nome}{p.user_id === io && ` (${t("Tu")})`}</span>{sotto && <span className="block truncate text-xs text-muted-foreground">{sotto}</span>}</span>
            </>;
            const classe = "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1";
            return <li key={p.id}>{onScriviA && p.user_id !== io && !canale.is_dm && p.profilo
              ? <button type="button" onClick={() => onScriviA(p.user_id)} aria-label={t("Apri chat con {nome}", { nome })} className={`${classe} hover:bg-muted`}>{dentro}</button>
              : <div className={classe}>{dentro}</div>}</li>;
          })}
        </ul>
      </Sezione>

      <Sezione titolo={t("File condivisi")} numero={file.data ? file.data.length : undefined} piu={(file.data?.length ?? 0) >= FILE_MAX}>
        {file.isError ? <Errore onRiprova={() => void file.refetch()} />
          : file.data?.length === 0 ? <p className="px-2 pb-1 text-[13px] text-muted-foreground">{t("Foto e documenti inviati qui si ritrovano tutti in questo punto.")}</p>
          : <>
            {foto.length > 0 && <div className="grid grid-cols-3 gap-1.5 px-2 pb-2">{foto.slice(0, quanti).map((m) => <FotoChat key={m.id} msg={m} className="aspect-square w-full" />)}</div>}
            {documenti.slice(0, quanti).map((m) => (
              <DocumentoChat key={m.id} msg={m} className="px-2 py-1.5 hover:bg-muted" sotto={`${t(profileName(profili.get(m.sender_id)))} · ${format(new Date(m.created_at), "dd/MM/yy")}`} />
            ))}
            {!tutti && (foto.length > PRIMI || documenti.length > PRIMI) && <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => setTutti(true)}>{t("Mostra tutti")}</Button>}
          </>}
      </Sezione>

      {!!fissati.data?.length && (
        <Sezione titolo={t("Fissati")} numero={fissati.data.length}>
          {fissati.data.map((m) => (
            <button key={m.id} type="button" onClick={() => onVai(m)} className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-muted">
              <span className="line-clamp-2 text-[13px]">{testoInRiga(m.content) || m.attachment_name}</span>
              <span className="text-xs text-muted-foreground">{t(profileName(profili.get(m.sender_id)))} · {format(new Date(m.created_at), "dd/MM/yy")}</span>
            </button>
          ))}
        </Sezione>
      )}

      <div className="p-2">
        <Button type="button" variant="ghost" size="sm" className="h-10 w-full justify-start gap-2 md:h-9" onClick={onFissa}>
          <Pin className={fissata ? "h-4 w-4 fill-current" : "h-4 w-4"} />{fissata ? t("Togli dall'alto") : t("Fissa in alto")}
        </Button>
      </div>
    </div>
  );
}

function Sezione({ titolo, numero, piu, azione, children }: { titolo: string; numero?: number; piu?: boolean; azione?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={titolo} className="p-2">
      <div className="flex min-h-8 items-center justify-between gap-2 px-2">
        <h4 className="text-xs font-semibold text-muted-foreground">{titolo}{!!numero && <span className="ml-1.5 font-normal tabular-nums">{numero}{piu && "+"}</span>}</h4>
        {azione}
      </div>
      {children}
    </section>
  );
}

function Errore({ onRiprova }: { onRiprova: () => void }) {
  const t = useT();
  return <div className="flex items-center justify-between gap-2 px-2 text-[13px]"><span>{t("Errore nel caricamento.")}</span><Button type="button" variant="outline" size="sm" className="h-8" onClick={onRiprova}>{t("Riprova")}</Button></div>;
}
