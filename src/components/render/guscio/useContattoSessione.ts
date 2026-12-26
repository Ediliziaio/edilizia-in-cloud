import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { TabellaSessione } from "@/lib/render/salvaConfigurazioneSessione";

/** Il cliente si sceglie anche dopo aver caricato la foto, o a render pronto: la sessione già creata lo deve sapere. */
export function useContattoSessione(tabella: TabellaSessione | "render_bagno_sessions", sessione: string | null, contatto: string | null, opportunita: string | null) {
  const salvato = useRef<string | null>(null);
  useEffect(() => {
    const chiave = `${sessione}|${contatto}|${opportunita}`;
    const stessaSessione = salvato.current?.startsWith(`${sessione}|`);
    if (!sessione || salvato.current === chiave) return;
    salvato.current = chiave;
    // Appena creata: contatto e opportunità sono già nella riga inserita.
    if (!stessaSessione) return;
    void supabase.from(tabella).update({ contact_id: contatto, opportunity_id: opportunita }).eq("id", sessione)
      .then(({ error }) => { if (error) { console.warn("Contatto del render non salvato", error.message); salvato.current = null; } });
  }, [tabella, sessione, contatto, opportunita]);
}
