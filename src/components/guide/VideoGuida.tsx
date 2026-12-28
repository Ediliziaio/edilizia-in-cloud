import { useState } from "react";
import { Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

/** Il video si chiede solo al clic: finché nessuno lo guarda non si scarica niente. */
export function VideoGuida({ file, titolo }: { file: string; titolo: string }) {
  const [url, setUrl] = useState<string>();
  const [stato, setStato] = useState<"fermo" | "apro" | "errore">("fermo");

  async function guarda() {
    setStato("apro");
    const { data, error } = await supabase.functions.invoke<{ url?: string }>("video-guida", { body: { file } });
    if (error || !data?.url) return setStato("errore");
    setUrl(data.url);
  }

  if (url) {
    return <video className="w-full rounded-lg border bg-black" controls autoPlay playsInline src={url} aria-label={`Video: ${titolo}`} />;
  }
  return (
    <div>
      <button type="button" disabled={stato === "apro"} onClick={guarda} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 font-medium hover:bg-muted">
        <Play aria-hidden className="h-4 w-4" />{stato === "apro" ? "Apro il video…" : "Guarda il video"}
      </button>
      {stato === "errore" && <p role="alert" className="mt-1 text-xs">Il video non si è aperto. Riprova.</p>}
    </div>
  );
}
