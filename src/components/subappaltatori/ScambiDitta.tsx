import { differenceInCalendarDays, parseISO } from "date-fns";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  caricaFileFascicolo,
  chiaviFascicolo,
  useEvidenzeFascicolo,
} from "@/hooks/useFascicoloCantiere";
import { toast } from "sonner";
import { Inbox } from "lucide-react";

const stati = {
  pubblicata: "In attesa della ditta",
  consegnata: "Da esaminare",
  integrazione: "Da integrare",
  accettata: "Acquisito nel fascicolo",
  ritirata: "Ritirata",
};
type Stato = keyof typeof stati;
type Evento = {
  id: string;
  evidenza: string;
  titolo: string;
  termine: string | null;
  stato: Stato;
  messaggio: string | null;
  percorso: string | null;
  documento: string | null;
  creato: string;
};
type Riga = { id: string; titolo: string; termine: string | null };
type FileApp = { id: string; nome_file: string; mio: boolean };
type Props =
  | { ambito: "app"; id: string; files: FileApp[]; carica: () => void }
  | {
    ambito: "ufficio";
    id: string;
    companyId: string;
    destinatario: string | null;
    email: string | null;
    scrive: boolean;
    apri: (path: string) => void;
    righe: Riga[];
  };
type Operazione = {
  r: Riga;
  stato: Stato;
  ultimo?: Evento;
  file?: string;
  nota?: string;
};
export function RichiesteUfficio(
  p: Omit<Extract<Props, { ambito: "ufficio" }>, "righe" | "ambito">,
) {
  const q = useEvidenzeFascicolo({ companyId: p.companyId, subId: p.id });
  if (!q.data || q.isError) return null;
  return (
    <ScambiDitta
      {...p}
      ambito="ufficio"
      righe={q.data.filter((x) =>
        !x.file_path &&
        ["da_richiedere", "richiesto", "integrazione"].includes(x.stato)
      )}
    />
  );
}
export function ScambiDitta(p: Props) {
  const { user } = useAuth();
  const t = useT(), qc = useQueryClient(), confirm = useConfirm();
  const [note, setNote] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, string>>({});
  const preferenza = "preavviso-documenti-" + user?.id;
  const [preavviso, setPreavviso] = useState(() => anticipo(preferenza));
  const key = ["scambi-ditta", p.ambito, p.id, user?.id];
  const q = useQuery({
    queryKey: key,
    enabled: !!user?.id,
    retry: false,
    refetchInterval: 60000,
    queryFn: () => leggiScambi(p.id,p.ambito==="app"),
  });
  const salva = useMutation({
    retry: false,
    networkMode: "always",
    mutationFn: async ({ r, stato, ultimo, file, nota }: Operazione) => {
      let path: string | null = null;
      if (stato === "accettata" && p.ambito === "ufficio" && ultimo?.percorso) {
        const { data, error } = await supabase.storage.from(
          "subappaltatori-documenti",
        ).download(ultimo.percorso);
        if (error || !data) throw Error(t("File non disponibile"));
        path = await caricaFileFascicolo(
          p.companyId,
          r.id,
          new File([data], ultimo.percorso.split("/").pop() || "documento", {
            type: data.type,
          }),
        );
      }
      const { error } = await supabase.rpc("scambio_ditta_scrivi" as never, {
        p_evidenza: r.id,
        p_stato: stato,
        p_precedente: ultimo?.id ?? null,
        p_documento: file || null,
        p_messaggio: nota?.trim() || null,
        p_scheda: p.ambito === "ufficio" ? p.id : null,
        p_destinatario: p.ambito === "ufficio" ? p.destinatario : null,
        p_file: path,
        p_titolo: r.titolo,
      } as never);
      if (error) throw error;
    },
    onSuccess: (_, v) => {
      toast.success(t(stati[v.stato]));
      setNote((x) => ({ ...x, [v.r.id]: "" }));
      setFiles((x) => ({ ...x, [v.r.id]: "" }));
    },
    onError: () =>
      toast.error(
        t("Operazione non confermata. Controlla lo stato e riprova."),
      ),
    onSettled: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: key }),
        qc.invalidateQueries({ queryKey: chiaviFascicolo }),
      ]);
    },
  });
  if (q.isError) {
    return (
      <Button
        variant="outline"
        onClick={() => void q.refetch()}
      >
        {t("Richieste app non disponibili · Riprova")}
      </Button>
    );
  }
  if (!q.data) return null;
  const eventi = q.data;
  const righe = new Map<string, Riga>();
  if (p.ambito === "ufficio") { for (const r of p.righe) righe.set(r.id, r); }
  for (const e of eventi) {
    if (!righe.has(e.evidenza)) {
      righe.set(e.evidenza, {
        id: e.evidenza,
        titolo: e.titolo,
        termine: e.termine,
      });
    }
  }
  if (!righe.size) return null;
  const perRichiesta = new Map<string, Evento[]>();
  for (const e of eventi) {
    if (!perRichiesta.has(e.evidenza)) perRichiesta.set(e.evidenza, []);
    perRichiesta.get(e.evidenza)!.push(e);
  }
  const elenco = Array.from(righe.values()).map((r) => {
    const storico = perRichiesta.get(r.id) ?? [];
    const ultimo = storico[0];
    const termine = ultimo?.termine;
    const attiva = ultimo &&
      ["pubblicata", "integrazione"].includes(ultimo.stato);
    const giorni = attiva && termine
      ? differenceInCalendarDays(parseISO(termine), new Date())
      : Infinity;
    const priorita = attiva
      ? 1
      : ultimo?.stato === "consegnata" && p.ambito === "ufficio"
      ? 0
      : !ultimo
      ? 2
      : 3;
    return { r, storico, ultimo, giorni, priorita };
  }).sort((a, b) => a.priorita - b.priorita || a.giorni - b.giorni);

  return (
    <Card>
      <CardHeader className="pb-3 max-sm:p-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Inbox className="size-4" />
          {t(
            p.ambito === "app"
              ? "Richieste dell’ufficio"
              : "Richieste nell’app",
          )}
        </CardTitle>
        {elenco.some((x) => Number.isFinite(x.giorni)) && (
          <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {t("Evidenzia le scadenze in questa pagina")}
            <select
              className="rounded-md border bg-background p-1 text-foreground"
              value={preavviso}
              onChange={(e) => {
                setPreavviso(Number(e.target.value));
                try {
                  localStorage.setItem(preferenza, e.target.value);
                } catch { /* preferenza limitata alla sessione */ }
              }}
            >
              {[0, 3, 7, 15, 30].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? t("Da oggi") : n + " " + t("giorni prima")}
                </option>
              ))}
            </select>
          </label>
        )}
      </CardHeader>
      <CardContent className="divide-y max-sm:p-3 max-sm:pt-0">
        {elenco.map(({ r, storico, ultimo, giorni }) => {
          const aperto = ultimo?.stato === "pubblicata" ||
            ultimo?.stato === "integrazione";
          const bozza = !ultimo || ultimo.stato === "ritirata";
          const titolo = bozza ? r.titolo : ultimo.titolo;
          const termine = bozza ? r.termine : ultimo.termine;
          const azione = (
            stato: Stato,
            label: string,
            disabilitato = false,
          ) => (
            <Button
              size="sm"
              variant="outline"
              disabled={disabilitato || salva.isPending}
              onClick={async () => {
                const file = p.ambito === "app" ? files[r.id] : undefined;
                const nota = stato === "integrazione" ? note[r.id] : undefined;
                const descrizione = [
                  titolo,
                  termine?.split("-").reverse().join("/"),
                  p.ambito === "ufficio"
                    ? p.email
                    : p.files.find((x) => x.id === file)?.nome_file,
                  nota,
                  stato === "pubblicata"
                    ? t(
                      "La ditta vedrà titolo e termine nell’app. Nessuna email.",
                    )
                    : stato === "accettata"
                    ? t("La verifica del documento rimane separata.")
                    : null,
                ].filter(Boolean).join(" · ");
                if (
                  await confirm({
                    title: t(label),
                    description: descrizione,
                    confirmLabel: t(label),
                  })
                ) salva.mutate({ r, stato, ultimo, file, nota });
              }}
            >
              {t(label)}
            </Button>
          );
          return (
            <div
              key={r.id}
              className="space-y-2 py-3 text-sm first:pt-0 last:pb-0"
            >
              <p className="break-words font-medium">{titolo}</p>
              <p className="text-xs text-muted-foreground">
                {ultimo ? t(stati[ultimo.stato]) : t("Bozza interna")}
                {termine &&
                  " · " + t("Entro il") + " " +
                    termine.split("-").reverse().join("/")}
              </p>
              {giorni <= preavviso && (
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                  {giorni < 0
                    ? t("Termine superato")
                    : giorni === 0
                    ? t("Scade oggi")
                    : t("In scadenza")}
                </p>
              )}
              {ultimo?.messaggio && (
                <p className="break-words">{ultimo.messaggio}</p>
              )}
              {p.ambito === "ufficio" && p.scrive && (
                <div className="flex flex-wrap gap-2">
                  {bozza && p.righe.some((x) => x.id === r.id) &&
                    (p.destinatario
                      ? azione("pubblicata", "Pubblica nell’app")
                      : t("Collega prima un account attivo alla ditta."))}
                  {ultimo?.stato === "consegnata" && (
                    <>
                      {ultimo.percorso && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => p.apri(ultimo.percorso!)}
                        >
                          {t("Apri consegna")}
                        </Button>
                      )}
                      {azione(
                        "accettata",
                        "Acquisisci nel fascicolo",
                        !ultimo.percorso,
                      )}
                      <input
                        className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1"
                        aria-label={t("Cosa integrare")}
                        placeholder={t("Cosa integrare")}
                        maxLength={500}
                        value={note[r.id] ?? ""}
                        onChange={(e) =>
                          setNote({ ...note, [r.id]: e.target.value })}
                      />
                      {azione(
                        "integrazione",
                        "Chiedi integrazione",
                        !note[r.id]?.trim(),
                      )}
                    </>
                  )}
                  {(aperto || ultimo?.stato === "consegnata") &&
                    azione("ritirata", "Ritira richiesta")}
                </div>
              )}
              {p.ambito === "app" && aperto && (
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label={t("Documento da consegnare")}
                    value={files[r.id] ?? ""}
                    onChange={(e) =>
                      setFiles({ ...files, [r.id]: e.target.value })}
                    className="w-full min-w-0 rounded-md border bg-background p-2"
                  >
                    <option value="">
                      {t("Scegli un tuo PDF o una foto caricata")}
                    </option>
                    {p.files.filter((x) =>
                      x.mio && !eventi.some((e) => e.documento === x.id) &&
                      /\.(pdf|jpg|jpeg|png|webp)$/i.test(x.nome_file)
                    ).map((x) => (
                      <option key={x.id} value={x.id}>{x.nome_file}</option>
                    ))}
                  </select>
                  <Button variant="outline" size="sm" onClick={p.carica}>
                    {t("Carica nuovo file")}
                  </Button>
                  {azione(
                    "consegnata",
                    "Consegna all’ufficio",
                    !files[r.id] || !p.files.some((x) => x.id === files[r.id]),
                  )}
                </div>
              )}
              {storico.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-muted-foreground">
                    {t("Storico richiesta")} · {storico.length}
                  </summary>
                  {storico.map((e) => (
                    <div key={e.id} className="mt-2 break-words">
                      {new Date(e.creato).toLocaleDateString("it-IT")} ·{" "}
                      {t(stati[e.stato])} {e.messaggio}{" "}
                      {p.ambito === "ufficio" && e.percorso && (
                        <Button
                          variant="link"
                          size="sm"
                          onClick={() => p.apri(e.percorso!)}
                        >
                          {t("Apri file")}
                        </Button>
                      )}
                    </div>
                  ))}
                </details>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function anticipo(chiave:string) {
  try {
    const n=localStorage.getItem(chiave);
    return n && ["0","3","7","15","30"].includes(n)?Number(n):7;
  } catch {return 7}
}
async function leggiScambi(id:string,app:boolean) {
  const {data,error}=await supabase.rpc("scambi_ditta" as never,{p_id:id,p_app:app} as never);
  if(error?.code==="PGRST202")return null;
  if(error)throw error;
  return (data??[]) as unknown as Evento[];
}

export function PromemoriaDitta({companyId,apri}:{companyId:string;apri:()=>void}) {
  const {user}=useAuth();
  const t=useT();
  const ditta=useQuery({
    queryKey:["sub-mia-ditta",companyId,user?.id],
    enabled:!!user?.id&&!!companyId,retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.from("subappaltatori").select("id")
        .eq("user_id",user!.id).eq("company_id",companyId).maybeSingle();
      if(error)throw error;
      return data?.id??null;
    }
  });
  const q=useQuery({
    queryKey:["scambi-ditta","app",ditta.data,user?.id],
    enabled:!!user?.id&&!!ditta.data&&!ditta.isError,retry:false,
    queryFn:()=>leggiScambi(ditta.data!,true),
    refetchInterval:query=>query.state.data===null?false:60000,
  });
  if(q.isError||ditta.isError||!q.data||!ditta.data) return null;
  const giorni=anticipo("preavviso-documenti-"+user?.id);
  // L'RPC ordina gli eventi dal più recente. Una consegna chiude l'avviso precedente.
  const ultimi=new Map<string,Evento>();
  for(const e of q.data) if(!ultimi.has(e.evidenza))ultimi.set(e.evidenza,e);
  const urgenti=[...ultimi.values()].filter(e=>e.stato==="integrazione"||
    (e.stato==="pubblicata" && (!e.termine||differenceInCalendarDays(parseISO(e.termine),new Date())<=giorni)));
  if(!urgenti.length)return null;
  return <Card className="flex flex-wrap items-center justify-between gap-2 border-amber-200 bg-amber-50 p-4 text-amber-950">
    <div><p className="font-semibold">{t("Richieste di documenti")} · {urgenti.length}</p>
      <p className="text-sm">{t("Controlla le scadenze e le integrazioni richieste.")}</p></div>
    <Button size="sm" variant="outline" onClick={apri}>{t("Apri richieste")}</Button>
  </Card>;
}
