import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";

interface Riga { id: string; descrizione: string; unita: string; quantita: string; prezzo: string; fonte?: string }
interface Documento { id: string; data: string; note: string; righe: Riga[]; versione: number }
interface Rapporto { id: string; ore_lavoro_effettive: number | null; ore_lavoro: number | null; materiali_usati: unknown }
// La tabella nuova entra nei tipi generati dopo l'applicazione della migrazione locale.
const db = supabase as any;
const vuota = (): Riga => ({ id: crypto.randomUUID(), descrizione: "", unita: "pz", quantita: "1", prezzo: "" });
const euro = (v: number) => v.toLocaleString("it-IT", { style: "currency", currency: "EUR" });

type Props = { ticketId: string; companyId: string; titolo: string; canEdit: boolean; giornoIniziale?: string; onPendingChange?: (pending: boolean) => void };
export function RendicontoAssistenza(props: Props) {
  const { companyId, ticketId } = props;
  const documento = useQuery({ queryKey: ["rendiconto-assistenza", companyId, ticketId], queryFn: async () => {
    const { data: record, error } = await db.from("rendiconti_assistenza").select("id,data,note,righe,versione").eq("company_id", companyId).eq("ticket_id", ticketId).maybeSingle();
    if (error) throw error;
    return record as Documento | null;
  } });
  if (documento.isLoading) return <p className="text-sm text-muted-foreground">Caricamento rendiconto…</p>;
  if (documento.isError) return <p role="alert" className="rounded-lg border border-allerta-300 p-3 text-sm">Non riesco a caricare il rendiconto. Riprova più tardi. <Button variant="link" onClick={() => void documento.refetch()}>Riprova</Button></p>;
  return <EditorRendiconto key={`${companyId}:${ticketId}`} {...props} iniziale={documento.data ?? null} />;
}

function EditorRendiconto({ ticketId, companyId, titolo, canEdit, iniziale, giornoIniziale, onPendingChange }: Props & { iniziale: Documento | null }) {
  const qc = useQueryClient();
  const chiave = ["rendiconto-assistenza", companyId, ticketId];
  const [righe, setRighe] = useState<Riga[]>(() => Array.isArray(iniziale?.righe) ? iniziale.righe : []);
  const [note, setNote] = useState(iniziale?.note ?? "");
  const [data, setData] = useState(() => iniziale?.data ?? giornoIniziale ?? new Date().toLocaleDateString("en-CA"));
  const [versione, setVersione] = useState<number | null>(iniziale?.versione ?? null);
  const rapportini = useQuery({ queryKey: ["rendiconto-assistenza-rapportini", companyId, ticketId], queryFn: async () => {
    const { data: records, error } = await db.from("rapportini_intervento").select("id,ore_lavoro_effettive,ore_lavoro,materiali_usati").eq("company_id", companyId).eq("ticket_id", ticketId).order("data_intervento");
    if (error) throw error;
    return (records ?? []) as Rapporto[];
  } });
  const senzaPrezzo = righe.filter((r) => r.prezzo.trim() === "").length;
  const valido = !!data && righe.length > 0 && righe.length <= 200 && righe.every((r) => r.descrizione.trim() && Number.isFinite(Number(r.quantita)) && Number(r.quantita) > 0 && (r.prezzo.trim() === "" || (Number.isFinite(Number(r.prezzo)) && Number(r.prezzo) >= 0)));
  const totale = useMemo(() => righe.reduce((s, r) => s + (Number(r.quantita) || 0) * (Number(r.prezzo) || 0), 0), [righe]);
  const cambia = (id: string, patch: Partial<Riga>) => setRighe((x) => x.map((r) => r.id === id ? { ...r, ...patch } : r));
  const salva = useMutation({ mutationFn: async () => {
    if (!canEdit) throw new Error("Non hai il permesso di modificare il rendiconto.");
    if (!valido) throw new Error("Inserisci una data, da 1 a 200 voci valide e quantità positive. I prezzi possono restare da definire.");
    const valori = { company_id: companyId, ticket_id: ticketId, data, note: note.trim(), righe };
    if (versione === null) {
      const { data: record, error } = await db.from("rendiconti_assistenza").insert(valori).select("versione").single();
      if (error) throw error;
      return record.versione as number;
    }
    const { data: record, error } = await db.from("rendiconti_assistenza").update({ ...valori, versione: versione + 1, updated_at: new Date().toISOString() }).eq("company_id", companyId).eq("ticket_id", ticketId).eq("versione", versione).select("versione").maybeSingle();
    if (error) throw error;
    if (!record) throw new Error("Il rendiconto è stato modificato da un'altra persona oppure non hai accesso. Copia le modifiche e ricarica prima di riprovare.");
    return record.versione as number;
  }, onSuccess: (v) => { setVersione(v); void qc.invalidateQueries({ queryKey: chiave }); void qc.invalidateQueries({ queryKey: ["rendiconti-assistenza-azienda"] }); toast.success("Rendiconto salvato in bozza"); }, onError: (e: Error) => toast.error("Rendiconto non salvato", { description: e.message }) });
  useEffect(() => { onPendingChange?.(salva.isPending); }, [salva.isPending, onPendingChange]);
  useEffect(() => () => { onPendingChange?.(false); }, [onPendingChange]);
  const importa = () => {
    setRighe((attuali) => {
      const presenti = new Set(attuali.map((r) => r.fonte).filter(Boolean));
      const nuove: Riga[] = [];
      for (const rapporto of rapportini.data ?? []) {
        const ore = rapporto.ore_lavoro_effettive ?? rapporto.ore_lavoro;
        const aggiungi = (fonte: string, descrizione: string, quantita: number, unita: string) => {
          if (!presenti.has(fonte) && descrizione && Number.isFinite(quantita) && quantita > 0) {
            nuove.push({ id: crypto.randomUUID(), fonte, descrizione, quantita: String(quantita), unita, prezzo: "" }); presenti.add(fonte);
          }
        };
        if (ore != null) aggiungi(`${rapporto.id}:ore`, "Manodopera", Number(ore), "ora");
        if (Array.isArray(rapporto.materiali_usati)) rapporto.materiali_usati.forEach((voce: unknown, i) => {
          const m = voce && typeof voce === "object" ? voce as Record<string, unknown> : {};
          aggiungi(`${rapporto.id}:materiale:${i}`, String(m.nome ?? m.descrizione ?? ""), Number(m.quantita), String(m.unita || "pz"));
        });
      }
      return [...attuali, ...nuove];
    });
  };
  const pdf = async () => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF(); let y = 20;
    doc.setFontSize(16); doc.text("Rendiconto assistenza — bozza", 15, y); y += 10;
    doc.setFontSize(10); const head = doc.splitTextToSize(`${titolo} · ${data}`, 180); doc.text(head, 15, y); y += head.length * 5 + 6;
    for (const r of righe) {
      const testo = doc.splitTextToSize(`${r.descrizione} · ${r.quantita} ${r.unita} × ${r.prezzo === "" ? "da definire" : euro(Number(r.prezzo))} = ${r.prezzo === "" ? "da definire" : euro(Number(r.quantita) * Number(r.prezzo))}`, 180);
      for (const linea of testo) {
        if (y > 275) { doc.addPage(); y = 20; }
        doc.text(linea, 15, y); y += 5;
      }
      y += 4;
    }
    if (note.trim()) {
      for (const linea of doc.splitTextToSize(`Note: ${note.trim()}`, 180)) {
        if (y > 275) { doc.addPage(); y = 20; }
        doc.text(linea, 15, y); y += 5;
      }
      y += 4;
    }
    if (y > 260) { doc.addPage(); y = 20; }
    doc.setFontSize(11); doc.text(`Totale ${senzaPrezzo ? "parziale" : ""} (IVA esclusa): ${euro(totale)}${senzaPrezzo ? ` · ${senzaPrezzo} voci da prezzare` : ""}`, 15, y);
    doc.save("rendiconto-assistenza-bozza.pdf");
  };
  return <Card><CardContent className="space-y-3 p-4">
    <div><h3 className="font-semibold">Rendiconto autonomo · bozza</h3><p className="text-sm text-muted-foreground">Documento per il cliente: inserisci i prezzi di vendita IVA esclusa. Non registra incassi o fatture.</p></div>
    <fieldset disabled={!canEdit || salva.isPending} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3"><div><Label htmlFor="rendiconto-data">Data</Label><Input id="rendiconto-data" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
        <Button type="button" variant="outline" onClick={() => setRighe((x) => [...x, vuota()])}>Aggiungi voce</Button>
        <Button type="button" variant="outline" disabled={rapportini.isLoading || rapportini.isError} onClick={importa}>Importa dai rapportini</Button></div>
      {rapportini.isError && <p role="alert" className="text-sm text-red-700">Rapportini non disponibili. <Button type="button" variant="link" onClick={() => void rapportini.refetch()}>Riprova</Button></p>}
      {righe.map((r, i) => <div key={r.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_5rem_6rem_7rem_auto] sm:items-end">
        <div><Label htmlFor={`ra-descrizione-${r.id}`}>Voce {i + 1}</Label><Input id={`ra-descrizione-${r.id}`} value={r.descrizione} onChange={(e) => cambia(r.id, { descrizione: e.target.value })} /></div>
        <div><Label htmlFor={`ra-unita-${r.id}`}>U.M.</Label><Input id={`ra-unita-${r.id}`} value={r.unita} onChange={(e) => cambia(r.id, { unita: e.target.value })} /></div>
        <div><Label htmlFor={`ra-quantita-${r.id}`}>Quantità</Label><Input id={`ra-quantita-${r.id}`} type="number" min="0" step="any" value={r.quantita} onChange={(e) => cambia(r.id, { quantita: e.target.value })} /></div>
        <div><Label htmlFor={`ra-prezzo-${r.id}`}>Prezzo €</Label><Input id={`ra-prezzo-${r.id}`} type="number" min="0" step="0.01" placeholder="Da definire" value={r.prezzo} onChange={(e) => cambia(r.id, { prezzo: e.target.value })} /></div>
        <Button type="button" variant="ghost" aria-label={`Rimuovi voce ${i + 1}`} onClick={() => setRighe((x) => x.filter((v) => v.id !== r.id))}>×</Button>
      </div>)}
      <div><Label htmlFor="ra-note">Note</Label><Input id="ra-note" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <Button type="button" disabled={salva.isPending} onClick={() => salva.mutate()}>Salva bozza</Button>
    </fieldset>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><p className="text-sm font-semibold">{senzaPrezzo ? "Totale parziale" : "Totale"} · IVA esclusa: {euro(totale)} {senzaPrezzo > 0 && <span className="font-normal text-muted-foreground">· {senzaPrezzo} voci da prezzare</span>}</p><Button type="button" variant="outline" disabled={!valido} onClick={() => void pdf()}>Scarica PDF</Button></div>
  </CardContent></Card>;
}
