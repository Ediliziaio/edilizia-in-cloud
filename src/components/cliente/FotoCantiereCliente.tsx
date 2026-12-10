/**
 * Le foto del cantiere, per il committente.
 *
 * L'impresa le scatta già: ogni rapportino del giornale lavori può avere foto, e
 * il rapportino ha un interruttore "Visibile nel portale cliente". Finora quello
 * che scattava il capocantiere restava dentro l'app dell'impresa, e il cliente
 * chiedeva per telefono "a che punto siamo".
 *
 * Raggruppate per giornata, che nel giornale lavori è l'unità reale di
 * avanzamento: una giornata = una fase di lavoro documentata.
 *
 * SOLO le pagine firmate e marcate visibili del cantiere che si sta guardando:
 * lo impone la vista `giornale_cliente`, che porta anche solo le quattro colonne
 * che qui si mostrano. Il bucket resta chiuso al cliente: gli indirizzi li firma
 * l'edge giornale-foto-cliente dopo aver controllato che la commessa sia sua.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Camera, ImageOff } from "lucide-react";
import { format, parseISO } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface FotoRiga {
  id: string;
  url: string;
  storage_path?: string | null;
  caption: string | null;
}

interface GiornataConFoto {
  id: string;
  data_lavori: string | null;
  lavorazioni_eseguite: string | null;
  avanzamento_percentuale: number | null;
  foto: FotoRiga[];
}

export function FotoCantiereCliente({ orderId }: { orderId: string }) {
  const t = useT();
  const [ingrandita, setIngrandita] = useState<FotoRiga | null>(null);

  const { data: giornate = [], isLoading } = useQuery<GiornataConFoto[]>({
    queryKey: ["cliente-foto-cantiere", orderId],
    enabled: !!orderId,
    staleTime: 60_000,
    queryFn: async () => {
      /* Si legge da `giornale_cliente` e non dalla tabella: la vista porta solo le colonne che
         questa scheda mostra. La regola della tabella concedeva al committente la riga intera —
         nota interna, GPS, immagine della firma, persone presenti — che qui non servono.
         Le condizioni (pagina firmata, segnata visibile, commessa sua) sono nella vista. */
      const db = supabase as unknown as SupabaseClient;
      const { data, error } = await db
        .from("giornale_cliente")
        .select("id, data_lavori, lavorazioni_eseguite, avanzamento_percentuale")
        .eq("order_id", orderId)
        .order("data_lavori", { ascending: false })
        .limit(60);
      if (error) throw error;
      const giornateViste = (data ?? []) as unknown as GiornataConFoto[];
      if (!giornateViste.length) return [];

      // Le foto hanno una regola loro e si chiedono a parte: dalla vista non si possono agganciare.
      const { data: fotoRighe, error: errFoto } = await db
        .from("giornale_foto")
        .select("id, url, storage_path, caption, giornale_id")
        .in("giornale_id", giornateViste.map((r) => r.id));
      if (errFoto) throw errFoto;
      const perGiornata = new Map<string, FotoRiga[]>();
      for (const f of ((fotoRighe ?? []) as unknown as Array<FotoRiga & { giornale_id: string }>)) {
        const elenco = perGiornata.get(f.giornale_id) ?? [];
        elenco.push(f);
        perGiornata.set(f.giornale_id, elenco);
      }
      const pagine = giornateViste.map((r) => ({ ...r, giornale_foto: perGiornata.get(r.id) ?? [] }));
      if (!pagine.some((r) => r.giornale_foto.length)) return [];

      const { data: firmate, error: errFirma } = await supabase.functions.invoke("giornale-foto-cliente", { body: { order_id: orderId } });
      if (errFirma) throw errFirma;
      const link = ((firmate as { link?: Record<string, string> } | null)?.link ?? {});

      // Senza indirizzo firmato la foto si salta: meglio nessuna foto che un'immagine rotta.
      return pagine
        .map((r) => ({ ...r, foto: (r.giornale_foto ?? []).filter((f) => link[f.id]).map((f) => ({ ...f, url: link[f.id] })) }))
        .filter((r) => r.foto.length > 0);
    },
  });

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Camera className="h-5 w-5" /> {t("Foto del cantiere")}
          </CardTitle>
        </CardHeader>
        <CardContent><Skeleton className="h-28 w-full" /></CardContent>
      </Card>
    );
  }

  if (giornate.length === 0) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Camera className="h-5 w-5" /> {t("Foto del cantiere")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <ImageOff className="h-4 w-4 shrink-0" />
          {t("Non ci sono ancora foto condivise per questo cantiere.")}
        </CardContent>
      </Card>
    );
  }

  const totaleFoto = giornate.reduce((n, g) => n + g.foto.length, 0);

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Camera className="h-5 w-5" /> {t("Foto del cantiere")}
            <span className="text-sm font-normal text-muted-foreground">
              · {giornate.length === 1
                ? t("{foto} foto in {giornate} giornata", { foto: totaleFoto, giornate: giornate.length })
                : t("{foto} foto in {giornate} giornate", { foto: totaleFoto, giornate: giornate.length })}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {giornate.map((g) => (
            <div key={g.id} className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <p className="text-sm font-medium">
                  {g.data_lavori
                    ? format(parseISO(g.data_lavori), "d MMMM yyyy", { locale: dateFnsCampo() })
                    : t("Data non indicata")}
                </p>
                {g.avanzamento_percentuale != null && g.avanzamento_percentuale > 0 && (
                  <span className="text-xs text-muted-foreground">{t("avanzamento {avanzamento_percentuale}%", { avanzamento_percentuale: String(g.avanzamento_percentuale ?? "") })}</span>
                )}
              </div>
              {g.lavorazioni_eseguite && (
                <p className="text-xs leading-4 text-muted-foreground">{g.lavorazioni_eseguite}</p>
              )}
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-6">
                {g.foto.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setIngrandita(f)}
                    className="overflow-hidden rounded-lg border transition-opacity hover:opacity-90"
                  >
                    <img
                      src={f.url}
                      alt={f.caption || t("Foto del cantiere")}
                      loading="lazy"
                      className="aspect-square w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={!!ingrandita} onOpenChange={(v) => { if (!v) setIngrandita(null); }}>
        <DialogContent className="max-w-3xl p-2">
          {ingrandita && (
            <figure className="space-y-2">
              <img
                src={ingrandita.url}
                alt={ingrandita.caption || t("Foto del cantiere")}
                className="max-h-[75dvh] w-full rounded-lg object-contain"
              />
              {ingrandita.caption && (
                <figcaption className="px-2 pb-1 text-center text-sm text-muted-foreground">
                  {ingrandita.caption}
                </figcaption>
              )}
            </figure>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
