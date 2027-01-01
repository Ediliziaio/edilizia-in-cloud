import {useState} from "react";
import { operativa } from "@/hooks/useModalitaProgrammazione";
import { oggiRoma } from "@/hooks/useOperai";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type { Controllo } from "@/lib/programmazione/controlliPubblicazione";
import { siSovrappongono,type Intervento,type MezzoGiorno,type Giornata } from "@/lib/programmazione/giornata";
import {
  etichettaProblema,
  type AnteprimaGiornate,
  type NomeDi,
} from "@/lib/programmazione/salvataggi";
export function ControlloPubblicazione(p: {
  cambio?: ReturnType<
    typeof import("@/lib/programmazione/sostituzioni").suggerisciCambio
  >;
  sostituisci?: (id: string) => void;
  nomeDi?: NomeDi;
  letture?:{id:string;nome:string;visto?:string;app?:boolean}[];
  materiali?:Intervento[];
  mezzi?:MezzoGiorno[];
  sostituisciMezzo?:(id:string,prima:string,dopo:string)=>void;
  company?:string;
  pubblicata?:string|null;
  libere?:number;
  assenti?:number;
  scope: string;
  g: Giornata;
  versione: number;
  controlli: Controllo[];
  verifica: (g: Giornata[]) => Promise<AnteprimaGiornate>;
  pronta: boolean;
  apri: (id: string) => void;
  chiudi: () => void;
  conferma: (comunica: boolean) => void;
}) {
  const q = useQuery({
    queryKey: [
      "programmazione",
      "controlla",p.g.giorno,
      p.scope,
      p.versione,
      p.g.interventi,
    ],
    enabled: p.pronta,
    queryFn: () => p.verifica([p.g]),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: true,
  });
  const [storico,apriStorico]=useState(false);
  const revisioni=useQuery({
    queryKey:["programmazione","storico",p.company,p.scope,p.g.giorno,p.versione,p.pubblicata],
    enabled:storico&&!!p.company&&p.pronta&&p.versione>0,
    gcTime:0,retry:false,
    queryFn:()=>operativa<{autore:string;istante:string;versione:number;pubblicazione:boolean}[]>("programmazione_storico",{
      p_company_id:p.company,p_giorno:p.g.giorno,p_versione:p.versione
    })
  });
  const delta=useQuery({
    queryKey:["programmazione","variazioni",p.company,p.scope,p.g.giorno,p.versione,p.pubblicata],
    enabled:!!p.company&&!!p.pubblicata&&p.pronta,
    gcTime:0,retry:false,
    queryFn:()=>operativa<{rimosse:number;schede:{id:string;nuova:boolean;campi:string[]}[]}|null>("programmazione_variazioni",{
      p_company_id:p.company,p_giorno:p.g.giorno,p_versione:p.versione
    })
  });
  const controlli: Controllo[] = [
    ...p.controlli,
    // L'orario sbagliato di una scheda è già fra i controlli della pagina, con la stessa regola del server.
    ...(q.data?.problemi ?? []).filter((x) => !(x.tipo === "orario_non_valido" && p.controlli.some((c) => c.blocco && c.id === x.interventoId))).map((x) => ({
      testo: etichettaProblema(x, p.nomeDi),
      blocco: x.bloccante,
      id: x.interventoId,
    })),
  ];
  const obsoleta = !!q.data && q.data.versioni[p.g.giorno] !== p.versione;
  const attesa = !p.pronta || q.isFetching || !q.data;
  const persone=new Set(p.g.interventi.flatMap(i=>i.persone)).size;
  const mezzi=new Set(p.g.interventi.flatMap(i=>i.mezzi)).size;
  const blocchi=controlli.filter(x=>x.blocco).length;
  const avvisi=controlli.length-blocchi;
  const bloccata =
    attesa || q.isError || obsoleta || controlli.some((x) => x.blocco);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) p.chiudi();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogTitle>Controlla la giornata del {p.g.giorno.split("-").reverse().join("/")}</DialogTitle>
        <DialogDescription>
          {p.g.interventi.length} {p.g.interventi.length===1?"intervento":"interventi"} ·{" "}
          {persone} {persone===1?"persona":"persone"}.{" "}
          {p.g.giorno<oggiRoma()
            ? "La giornata è passata: la pubblicazione aggiorna Campo senza avvisare nessuno."
            : "La pubblicazione aggiorna Campo e avvisa chi è interessato dalle variazioni. Per WhatsApp scegli i destinatari nel passaggio successivo."}
        </DialogDescription>
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm">
          <span>{mezzi} {mezzi===1?"mezzo":"mezzi"}</span>
          {p.libere!=null && <span>{p.libere} da assegnare</span>}
          {p.assenti!=null && <span>{p.assenti} {p.assenti===1?"assente":"assenti"}</span>}
          <strong>{blocchi} {blocchi===1?"blocco":"blocchi"} · {avvisi} {avvisi===1?"avviso":"avvisi"}</strong>
        </div>
        {p.company&&p.versione>0&&<details className="text-sm" onToggle={e=>apriStorico(e.currentTarget.open)}>
          <summary className="cursor-pointer font-medium">Cronologia della giornata</summary>
          {storico&&(!p.pronta||obsoleta?"Verifica la versione della giornata":revisioni.isFetching?"Caricamento…":revisioni.isError?
            <button type="button" className="underline" onClick={()=>void revisioni.refetch()}>Cronologia non disponibile · Riprova</button>:
            !revisioni.data?.length?"Nessuna revisione registrata":<ol className="mt-2 max-h-40 overflow-auto">
            {revisioni.data.map((r,k)=><li className="border-t py-2" key={k}>
              <b>{r.pubblicazione?"Pubblicazione":"Modifica"} · v{r.versione}</b> · {r.autore} · {new Date(r.istante).toLocaleString("it-IT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Rome"})}
            </li>)}
          </ol>)}
        </details>}
        {!!p.materiali?.length && <details className="rounded-lg border border-orange-200 p-3 text-sm"><summary className="cursor-pointer">Materiali da verificare · {p.materiali.length}</summary>
          {p.materiali.map(i=><button type="button" className="block py-1 underline" key={i.id} onClick={()=>p.apri(i.id)}>{i.titolo}</button>)}
        </details>}
        {!!p.letture?.length && <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer">Programma visto da {p.letture.filter(r=>r.visto).length} su {p.letture.length}</summary>
          {p.letture.map(r=><p key={r.id} className="mt-1 flex justify-between gap-2"><span>{r.nome}</span><span>{r.visto?"Visto":r.app===false?"Senza app":"Nessuna conferma"}</span></p>)}
        </details>}
        {p.sostituisciMezzo&&!attesa&&!obsoleta&&!q.isError&&p.g.interventi.flatMap(i=>i.mezzi.map(id=>{
          const m=p.mezzi?.find(x=>x.id===id);
          if(!m?.stato||m.stato==="in_servizio")return null;
          const liberi=p.mezzi?.filter(x=>x.stato==="in_servizio"&&!!x.attrezzatura===!!m.attrezzatura&&!i.mezzi.includes(x.id)&&!p.g.interventi.some(t=>t.mezzi.includes(x.id)&&siSovrappongono(t,i)));
          return <div key={i.id+id} className="rounded-lg border p-3 text-sm"><b>{i.titolo} · Sostituisci {m.nome}</b>
            <p>Verifica l’idoneità prima di scegliere un mezzo libero.</p>
            {liberi?.length?liberi.map(x=><Button variant="outline" className="mr-1 mt-1" key={x.id} onClick={()=>p.sostituisciMezzo?.(i.id,id,x.id)}>{x.nome} {x.targa}</Button>):"Nessuna alternativa disponibile"}
          </div>
        }))}
        {p.pubblicata && <section className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm">
          <h3 className="mb-1 font-semibold">Dall’ultima pubblicazione</h3>
          {!p.pronta || obsoleta ? "Verifica la versione della giornata" : delta.isFetching ? "Confronto in corso…" : delta.isError ?
            <button type="button" className="underline" onClick={()=>void delta.refetch()}>Confronto non riuscito · Riprova</button> :
            !delta.data?.schede ? "Confronto non disponibile per questa pubblicazione" :
            <>
              {!delta.data.schede.length&&!delta.data.rimosse && "Nessuna scheda modificata"}
              {!!delta.data.rimosse && <p>Schede rimosse · {delta.data.rimosse}</p>}
              {delta.data.schede.map(r=><button type="button" className="block w-full py-1 text-left hover:underline" key={r.id} onClick={()=>p.apri(r.id)}>
                <strong>{p.g.interventi.find(i=>i.id===r.id)?.titolo || "Intervento"}</strong> · {r.nuova?"Nuova scheda":r.campi.join(", ")}
              </button>)}
            </>}
        </section>}
        {!p.g.interventi.length && (
          <p role="alert">
            La giornata è vuota. Pubblicandola comunichi la rimozione delle
            assegnazioni precedenti.
          </p>
        )}
        {obsoleta ? (
          <p role="alert">
            La giornata è cambiata. Ricarica prima di pubblicare.
          </p>
        ) : q.isError ? (
          <Button variant="outline" onClick={() => void q.refetch()}>
            Controllo non riuscito · Riprova
          </Button>
        ) : attesa ? (
          <p role="status">
            Attendo salvataggio e verifica delle disponibilità…
          </p>
        ) : (
          !controlli.length && (
            <p role="status" className="text-emerald-700">
              Nessun conflitto rilevato
            </p>
          )
        )}
        {controlli.length > 0 && (
          <ul className="divide-y text-sm">
            {controlli
              .sort((a, b) => Number(b.blocco) - Number(a.blocco))
              .map((x, k) => (
                <li
                  key={k}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <span
                    className={x.blocco ? "text-destructive" : "text-orange-800"}
                  >
                    <strong>{x.blocco ? "Bloccante" : "Da verificare"}</strong>{" "}
                    · {x.testo}
                  </span>
                  {x.id && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => p.apri(x.id!)}
                    >
                      Apri
                    </Button>
                  )}
                </li>
              ))}
          </ul>
        )}
        {p.cambio && p.sostituisci && !attesa && !obsoleta && !q.isError && (
          <section className="rounded-xl border bg-slate-50 p-3 text-sm">
            <h3 className="font-semibold">
              Sostituisci {p.cambio.uscente.nome} {p.cambio.uscente.cognome} ·{" "}
              {p.cambio.da.titolo}
            </h3>
            {p.cambio.da.capoId === p.cambio.uscente.id && (
              <p>Scegli poi il nuovo caposquadra nella scheda.</p>
            )}
            {!p.cambio.opzioni.length && (
              <p>
                Nessun sostituto disponibile con i requisiti richiesti. Apri la
                scheda per cambiare orario.
              </p>
            )}
            {p.cambio.opzioni.map((x) => (
              <button
                key={x.personaId}
                type="button"
                className="mt-2 block min-h-11 w-full rounded-lg border bg-white px-3 py-2 text-left hover:border-primary"
                onClick={() => p.sostituisci?.(x.personaId)}
              >
                <strong className="text-primary">
                  Sostituisci con {x.persona.nome} {x.persona.cognome}
                </strong>{" "}
                · {x.motivo}
              </button>
            ))}
          </section>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={p.chiudi}>
            Annulla
          </Button>
          <Button disabled={bloccata} onClick={() => p.conferma(false)}>
            Pubblica
          </Button>
          <Button
            className="max-sm:!basis-full"
            disabled={bloccata || !p.g.interventi.length}
            onClick={() => p.conferma(true)}
          >
            Pubblica e comunica
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
