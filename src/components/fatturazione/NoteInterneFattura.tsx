/** Le note gestionali non modificano il documento fiscale, il PDF o l'XML. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { AutosalvaNota, type BozzaNota } from "@/lib/fatturazione/autosalvaNota";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Il controller sopravvive a una chiusura/riapertura finché l'invio è pendente.
// Due istanze temporanee dello stesso documento condividono la coda delle scritture.
const editorAttivi = new Map<string, { editor: AutosalvaNota; chiavi: Set<string> }>();

type Props = {
  tabella: "fatture_ricevute" | "invoices" | "documenti_fiscali";
  id: string; companyId: string; valore: string | null | undefined;
  puoModificare: boolean; chiaviDaAggiornare: string[];
};

export function NoteInterneFattura(props: Props) {
  const { user } = useAuth();
  return <EditorNota key={JSON.stringify([user?.id, props.tabella, props.companyId, props.id])} {...props} utente={user?.id ?? ""} />;
}

function EditorNota({ tabella, id, companyId, valore, puoModificare, chiaviDaAggiornare, utente }: Props & { utente: string }) {
  const t = useT();
  const qc = useQueryClient();
  const chiave = `nota-fattura:${utente}:${companyId}:${tabella}:${id}`;
  const [controllo] = useState(() => {
    const esistente = editorAttivi.get(chiave);
    if (esistente) {
      chiaviDaAggiornare.forEach(k => esistente.chiavi.add(k));
      return esistente;
    }
    const chiavi = new Set(chiaviDaAggiornare);
    let bozza: BozzaNota | null = null;
    try {
      const letta = JSON.parse(sessionStorage.getItem(chiave) ?? "null");
      if (puoModificare && letta && typeof letta.testo === "string" && letta.testo.length <= 4000
        && (letta.base === null || typeof letta.base === "string")) bozza = letta;
    } catch { /* Lo storage del browser può essere disabilitato. */ }
    const editor = new AutosalvaNota(valore ?? null, async modifica => {
      const query = supabase.from(tabella).update({ note_interne: modifica.testo === "" ? null : modifica.testo })
        .eq("id", id).eq("company_id", companyId);
      const { data, error } = await (modifica.base === null ? query.is("note_interne", null) : query.eq("note_interne", modifica.base))
        .select("id").maybeSingle();
      if (error) throw error;
      if (data) return true;
      // Una riapertura durante l'invio può ritrovare lo stesso testo già salvato.
      const attuale = await supabase.from(tabella).select("note_interne").eq("id", id).eq("company_id", companyId).maybeSingle();
      if (attuale.error) throw attuale.error;
      const identica = !!attuale.data && (attuale.data.note_interne ?? "") === modifica.testo;
      return identica;
    }, modifica => {
      try {
        if (modifica) sessionStorage.setItem(chiave, JSON.stringify(modifica));
        else sessionStorage.removeItem(chiave);
      } catch { /* Il salvataggio sul server resta disponibile. */ }
    }, bozza, () => { void Promise.all([...chiavi].map(k => qc.invalidateQueries({ queryKey: [k] }))); });
    const nuovo = { editor, chiavi };
    editorAttivi.set(chiave, nuovo);
    return nuovo;
  });
  const { editor } = controllo;
  const nota = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  useEffect(() => { editor.osserva(valore ?? null); }, [editor, valore]);
  useEffect(() => {
    editorAttivi.set(chiave, controllo);
    if (puoModificare) void editor.flush();
    const inUscita = (event: BeforeUnloadEvent) => {
      void editor.flush();
      if (editor.getSnapshot().stato !== "salvato") { event.preventDefault(); event.returnValue = ""; }
    };
    if (puoModificare) window.addEventListener("beforeunload", inUscita);
    return () => {
      window.removeEventListener("beforeunload", inUscita);
      void (puoModificare ? editor.flush() : Promise.resolve()).finally(() => {
        if (!editor.inUso() && editorAttivi.get(chiave) === controllo) editorAttivi.delete(chiave);
      });
    };
  }, [editor, controllo, chiave, puoModificare]);
  if (!puoModificare && !nota.salvato) return null;
  return <div className="space-y-1.5">
    <Label htmlFor={`note-interne-${id}`}>{t("Note interne")}</Label>
    <Textarea id={`note-interne-${id}`} value={puoModificare ? nota.testo : nota.salvato ?? ""}
      onChange={e => editor.modifica(e.target.value)} onBlur={() => { if (puoModificare) void editor.flush(); }}
      readOnly={!puoModificare} maxLength={4000} rows={3}
      placeholder={t("Le vedete solo voi: si cercano dalla lista e non finiscono sul documento.")} />
    {puoModificare && <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
      {t(nota.stato === "salvato" ? "Salvato" : nota.stato === "errore" ? "Nota non salvata. La tua bozza è ancora qui."
        : nota.stato === "conflitto" ? "La nota è cambiata o non è più modificabile. La tua bozza è ancora qui." : "Salvataggio…")}
    </p>}
    {puoModificare && nota.stato === "errore" && <Button type="button" size="sm" variant="outline" onClick={() => void editor.flush()}>{t("Riprova")}</Button>}
    {puoModificare && nota.stato === "conflitto" && <div className="space-y-2 rounded-md border p-2.5 text-sm">
      <p className="max-h-32 overflow-auto whitespace-pre-wrap break-words">{nota.salvato || t("La nota salvata è vuota.")}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => editor.risolvi(false)}>{t("Usa la nota salvata")}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => editor.risolvi(true)}>{t("Tieni la mia bozza")}</Button>
      </div>
    </div>}
  </div>;
}
