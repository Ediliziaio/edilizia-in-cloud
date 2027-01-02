import type { PersonaSpesa } from "@/lib/costi/personeSpese";
import { useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euro } from "@/lib/campo/spese";
import { centesimiSpesa, type VoceArchivio } from "@/lib/costi/speseRicevute";

const colonne = ["Data","Descrizione","Persona","Categoria","Destinazione","Pagamento","Imponibile","IVA","Totale","Stato"];
const giorno = (r: VoceArchivio) => r.documento_data || r.due_date;
const data = (iso:string) => iso.split("-").reverse().join("/");
const iva = (r:VoceArchivio) => centesimiSpesa(r) - Math.round(r.amount*100);

export function ArchivioSpese({ righe, limite, dove, aperto, espandi, persone, foto, dettagli }: {
  righe: VoceArchivio[];
  limite: number;
  dove: (r:VoceArchivio)=>string;
  aperto?: string;
  espandi: (id?:string)=>void;
  persone?: Record<string,PersonaSpesa>;
  foto?: (r:VoceArchivio)=>ReactNode;
  dettagli: (r:VoceArchivio)=>ReactNode;
}) {
  const t = useT();
  const mobile = useIsMobile();
  const origine = useRef<HTMLButtonElement | null>(null);
  const [ordine, ordina] = useState({ indice:0, verso:-1 });
  const categoria = (r:VoceArchivio) => r.category==="spese_cantiere" ? t("Dal personale") : r.category || t("Altro");
  const persona = (r:VoceArchivio) => persone?.[r.id]?.dipendente || persone?.[r.id]?.registrataDa || "—";
  const ruolo = (r:VoceArchivio) => persone?.[r.id]?.dipendente ? t("Presentata da") : t("Registrata da");
  const metodo = (r:VoceArchivio) => persone?.[r.id]?.pagamento==="soldi_miei" ? t("Anticipo personale")
    : persone?.[r.id]?.pagamento==="carta_aziendale" ? t("Carta aziendale") : r.payment_method === "carta" ? t("Carta aziendale")
    : r.payment_method === "contanti" ? t("Contanti aziendali") : r.payment_method?.replaceAll("_"," ") || "—";
  const stato = (r:VoceArchivio) => t(r.is_paid ? "Pagata" : "Da pagare");
  const valori = (r:VoceArchivio) => [giorno(r),r.name,persona(r),categoria(r),dove(r),metodo(r),Number(r.amount),iva(r),centesimiSpesa(r),stato(r)];
  const ordinate = righe.map(r=>({r,chiave:valori(r)[ordine.indice]})).sort((a,b)=>ordine.verso*(
    typeof a.chiave==="number" && typeof b.chiave==="number" ? a.chiave-b.chiave :
    String(a.chiave).localeCompare(String(b.chiave),"it",{numeric:true})
  )).slice(0,limite);
  const scelta = righe.find(r=>r.id===aperto);
  const badge = (r:VoceArchivio) => <span className="sr-stato" data-pagata={r.is_paid}>{stato(r)}</span>;
  function apri(r:VoceArchivio, pulsante:HTMLButtonElement|null) {
    origine.current=pulsante;
    espandi(r.id);
  }
  const info=scelta && persone?.[scelta.id];
  return <>
    {mobile ? ordinate.map(({r})=><div key={r.id} className="sr-riga">
      <button aria-haspopup="dialog" onClick={e=>apri(r,e.currentTarget)}>
        <span><b>{r.name}</b><small>{data(giorno(r))} · {categoria(r)}</small></span>
        <span className="sr-dove">{dove(r)}{persona(r)!=="—" && <small>{ruolo(r)} · {persona(r)}</small>}</span>
        <span className="sr-somma"><b>{euro(centesimiSpesa(r)/100)}</b><small>{stato(r)}</small></span>
      </button>
    </div>) : <Table className="sr-tabella" wrapperClassName="max-h-[60vh]" aria-label={t("Archivio del mese")}>
      <TableHeader><TableRow>{colonne.map((nome,i)=>{
        const Icona = ordine.indice!==i ? ArrowUpDown : ordine.verso===1 ? ArrowUp : ArrowDown;
        return <TableHead key={nome} scope="col" aria-sort={ordine.indice===i ? ordine.verso===1?"ascending":"descending" : undefined}>
          <button onClick={()=>ordina({indice:i,verso:ordine.indice===i?-ordine.verso:1})}>{t(nome)}<Icona size={13}/></button>
        </TableHead>;
      })}</TableRow></TableHeader>
      <TableBody>{ordinate.map(({r})=><TableRow key={r.id} onClick={e=>apri(r,e.currentTarget.querySelector("button"))}>
        <TableCell>{data(giorno(r))}</TableCell>
        <TableCell><button aria-haspopup="dialog" title={r.name}>{r.name}</button></TableCell>
        <TableCell title={persona(r)==="—"?undefined:ruolo(r)+" · "+persona(r)}>{persona(r)}</TableCell>
        <TableCell title={categoria(r)}>{categoria(r)}</TableCell>
        <TableCell title={dove(r)}>{dove(r)}</TableCell>
        <TableCell>{metodo(r)}</TableCell>
        <TableCell>{euro(Number(r.amount))}</TableCell>
        <TableCell>{euro(iva(r)/100)}</TableCell>
        <TableCell><strong>{euro(centesimiSpesa(r)/100)}</strong></TableCell>
        <TableCell>{badge(r)}<ChevronRight size={15} className="inline ms-2"/></TableCell>
      </TableRow>)}</TableBody>
    </Table>}
    <Dialog open={!!scelta} onOpenChange={v=>{if(!v) espandi();}}>
      {scelta && <DialogContent ampiezza="spazio" struttura="scorrevole" onCloseAutoFocus={e=>{
        if(origine.current?.isConnected){e.preventDefault();origine.current.focus({preventScroll:true});}
      }}>
        <DialogHeader>
          <DialogTitle className="break-words pe-6">{scelta.name}</DialogTitle>
          <DialogDescription>{data(giorno(scelta))} · {categoria(scelta)}</DialogDescription>
        </DialogHeader>
        <div className="sr-finestra">
          {foto?.(scelta)}
          <div className="sr-dettaglio">
          <div className="sr-lordo"><strong>{euro(centesimiSpesa(scelta)/100)}</strong>{badge(scelta)}</div>
          <dl>{[
            ...(info?.dipendente ? [[t("Presentata da"),info.dipendente]] : []),
            ...(info?.registrataDa ? [[t("Registrata da"),info.registrataDa]] : []),
            ...(info?.approvataIl ? [[t("Approvata il"),data(info.approvataIl.slice(0,10))]] : []),
            [t("Destinazione"),dove(scelta)],[t("Pagamento"),metodo(scelta)],
            [t("Data documento"),scelta.documento_data?data(scelta.documento_data):"—"],[t("Scadenza"),data(scelta.due_date)],
            [t("Imponibile"),euro(Number(scelta.amount))],[t("IVA"),euro(iva(scelta)/100)+(scelta.vat_rate!=null?" ("+scelta.vat_rate+"%)":"")],
            ...(scelta.documento_riferimento ? [[t("Riferimento"),scelta.documento_riferimento]] : []),
            ...(scelta.is_paid && scelta.paid_date ? [[t("Data pagamento"),data(scelta.paid_date)]] : []),
          ].map(([nome,valore])=><div key={nome}><dt>{nome}</dt><dd>{valore}</dd></div>)}</dl>
          {scelta.notes && <div className="whitespace-pre-wrap break-words"><strong>{t("Note")}</strong><p>{scelta.notes}</p></div>}
          {info?.notaUfficio && <div className="whitespace-pre-wrap break-words"><strong>{t("Nota ufficio")}</strong><p>{info.notaUfficio}</p></div>}
          {dettagli(scelta)}
          </div>
        </div>
      </DialogContent>}
    </Dialog>
  </>;
}
