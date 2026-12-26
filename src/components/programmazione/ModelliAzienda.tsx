import { useState } from "react";
import { operativa } from "@/hooks/useModalitaProgrammazione";
import { Button } from "@/components/ui/button";

interface Modello {id: string; nome: string; testo: string}

export function ModelliAzienda({company,admin,aggiungi}: {
  company:string; admin?:boolean; aggiungi:(testo:string)=>void;
}) {
  const [lista,setLista] = useState<Modello[]>([]);
  const [attesa,setAttesa] = useState(false);
  const [errore,setErrore] = useState("");
  const [nome,setNome] = useState("");
  const [testo,setTesto] = useState("");
  const [elimina,setElimina] = useState("");
  async function carica(args:Record<string,string> = {}) {
    setAttesa(true);
    setErrore("");
    try {
      const dati = await operativa<Modello[]>("programmazione_modelli_condivisi",{p_company_id:company,...args});
      setLista(dati);
      if (args.p_nome) {setNome(""); setTesto("");}
      setElimina("");
    } catch (e) {
      setLista([]);
      setErrore((e as {code?:string}).code === "23505" ? "Nome già usato. Scegli un altro nome." : "Modelli non disponibili. Riprova.");
    } finally {setAttesa(false);}
  }
  return <details onToggle={e=>{if(e.currentTarget.open && !attesa) void carica();}}>
    <summary className="cursor-pointer">Modelli aziendali</summary>
    {errore && <p role="alert" className="py-1 text-xs text-orange-800">{errore} <button type="button" className="underline" onClick={()=>void carica()}>Ricarica</button></p>}
    <fieldset disabled={attesa} className="min-w-0 space-y-2">
      {attesa && <p role="status">Aggiornamento modelli…</p>}
      {!attesa && !errore && !lista.length && <p>Nessun modello condiviso.</p>}
      {lista.map(m=><div key={m.id} className="space-y-2 rounded-lg border p-3">
        <strong className="break-words">{m.nome}</strong>
        <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words">{m.testo}</p>
        <Button type="button" size="sm" variant="outline" onClick={()=>aggiungi(m.testo)}>Inserisci negli appunti</Button>
        {admin && (elimina===m.id ? <>
          <Button type="button" size="sm" variant="destructive" onClick={()=>void carica({p_elimina:m.id})}>Elimina per tutti</Button>
          <Button type="button" variant="ghost" onClick={()=>setElimina("")}>Annulla</Button>
        </> : <Button type="button" variant="ghost" onClick={()=>setElimina(m.id)}>Elimina</Button>)}
      </div>)}
      {admin && <details>
        <summary className="cursor-pointer py-2">Nuovo modello aziendale</summary>
        <p className="text-xs">Visibile a chi può modificare la programmazione di questa azienda.</p>
        <input aria-label="Nome del modello aziendale" placeholder="Es. Squadra posa" className="my-2 w-full h-9 min-w-0 rounded-md border bg-card px-2.5 text-sm" value={nome} maxLength={80} onChange={e=>setNome(e.target.value)}/>
        <textarea aria-label="Testo del modello aziendale" placeholder="Scrivi il testo da condividere…" className="w-full rounded-md border bg-card px-2.5 py-2 text-sm" rows={4} maxLength={16000} value={testo} onChange={e=>setTesto(e.target.value)}/>
        <Button type="button" variant="outline" className="mt-2 h-9" disabled={!nome.trim() || !testo.trim()} onClick={()=>void carica({p_nome:nome.trim(),p_testo:testo})}>Salva per l’azienda</Button>
      </details>}
    </fieldset>
  </details>;
}
