import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  conservaFoto,
  fotoDaInviare,
  proveLocali,
  rimuoviProva,
  type Prova,
} from "@/lib/attivita/proveLocali";

export function ProveCantiere({
  ambito,
  carica,
  occupato,
  nomi,
  delega,
}: {
  ambito: string;
  carica: (files: File[]) => Promise<boolean | undefined>;
  occupato: boolean;
  nomi: string[];
  delega?: (s: string) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const prove = useQuery({
    queryKey: ["prove-locali", ambito],
    queryFn: () => proveLocali(ambito),
    networkMode: "always",
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: "always",
  });
  async function invia(p: Prova, scarta = false) {
    if (busy || occupato || p.ambito !== ambito) return;
    setBusy(true);
    try {
      const file = scarta || nomi.includes(p.nome) ? null : await fotoDaInviare(p.id, ambito);
      if (!file || await carica([file])) {
        await rimuoviProva(p.id);
      }
    } catch {
      toast.error(t("Controlla gli allegati prima di riprovare."));
    } finally {
      await prove.refetch();
      setBusy(false);
    }
  }
  async function acquisisci(file: File, tipo: string) {
    if (busy || occupato) return;
    if (
      !/^image\/(png|jpe?g|webp|heic)$/i.test(file.type) ||
      file.size > 20 * 1024 * 1024
    ) {
      toast.error(t("Scegli una foto JPG, PNG, WebP o HEIC fino a 20 MB."));
      return;
    }
    setBusy(true);
    try {
      const nome =
        tipo + "-" + crypto.randomUUID() + "." + file.type.split("/")[1];
      const foto = new File([file], nome, { type: file.type });
      if (navigator.onLine && (await carica([foto]))) return;
      await conservaFoto(ambito, foto);
      await prove.refetch();
      toast.info(t("Foto sul dispositivo. Inviala quando torna la rete."));
    } catch {
      toast.error(t("Foto non salvata. Conserva l’originale e riprova."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset
      disabled={busy || occupato}
      className="space-y-2 rounded-lg border p-3 text-xs"
    >
      <legend className="px-1 font-semibold">{t("Prove di cantiere")}</legend>
      <div className="flex flex-wrap gap-2">
        {["Prima", "Dopo", "Planimetria", "Difformità"].map((tipo) => (
          <label
            key={tipo}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 font-medium focus-within:ring-2"
          >
            {t(tipo)}
            {nomi.some((n) => n.startsWith(tipo + "-")) && " ✓"}
            <input
              type="file"
              className="sr-only"
              accept="image/*"
              capture={tipo === "Planimetria" ? undefined : "environment"}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void acquisisci(f, tipo);
              }}
            />
          </label>
        ))}
        {delega && (
          <button
            type="button"
            className="min-h-11 text-primary"
            onClick={() => delega(t("Non conformità da risolvere · "))}
          >
            {t("Delega correzione")}
          </button>
        )}
      </div>
      <p className="text-muted-foreground">
        {t(
          "Sulla planimetria usa Annota per segnare i punti. Se l’invio fallisce, puoi riprovare da questo dispositivo entro 24 ore.",
        )}
      </p>
      {prove.isError && (
        <p role="alert">{t("Salvataggio locale non disponibile.")}</p>
      )}
      {prove.data?.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1 truncate">
            {p.nome.split("-")[0]} ·{" "}
            {new Date(p.scadenza - 86400000).toLocaleTimeString("it-IT")} ·{" "}
            {t(nomi.includes(p.nome) ? "Ricevuta" : "Da inviare")}
          </span>
          <button
            type="button"
            className="min-h-10 text-primary"
            onClick={() => void invia(p)}
          >
            {t(nomi.includes(p.nome) ? "Rimuovi copia locale" : "Invia")}
          </button>
          {!nomi.includes(p.nome) && (
            <button
              type="button"
              className="min-h-10"
              onClick={() => {
                if (window.confirm(t("Eliminare la foto non inviata?")))
                  void invia(p, true);
              }}
            >
              {t("Scarta")}
            </button>
          )}
        </div>
      ))}
    </fieldset>
  );
}
