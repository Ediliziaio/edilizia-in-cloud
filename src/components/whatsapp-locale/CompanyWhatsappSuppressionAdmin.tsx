import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { companyWaInvoke } from "@/hooks/useCompanyWhatsappLocale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Opposition = {
  recipient_phone: string;
  reason: string;
  suppressed_at: string;
  version: number;
};
/** Super Admin only. Backend repeats authorization; no direct browser DB writes. */
export function CompanyWhatsappSuppressionAdmin(
  { companyId }: { companyId: string },
) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [phone, setPhone] = useState("");
  const [selected, setSelected] = useState<Opposition | null>(null);
  const [reference, setReference] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["admin-company-openwa-suppressions", companyId, phone],
    enabled: open,
    queryFn: () =>
      companyWaInvoke<{ suppressions: Opposition[] }>(
        "admin_list_suppressions",
        companyId,
        { phone },
      ),
    retry: false,
  });
  const release = async () => {
    if (!selected || !confirmed || reference.trim().length < 10 || busy) return;
    setBusy(true);
    try {
      await companyWaInvoke("admin_release_suppression", companyId, {
        phone: selected.recipient_phone,
        version: selected.version,
        reference: reference.trim(),
        confirmed: true,
      });
      setSelected(null);
      setReference("");
      setConfirmed(false);
      await q.refetch();
      toast.success("Opposizione rimossa. I vecchi invii rimangono annullati.");
    } catch (e) {
      toast.error((e as Error).message);
      await q.refetch();
      setSelected(null);
      setConfirmed(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Opposizioni WhatsApp e nuove richieste di contatto</summary>
      {open && (
        <div className="space-y-3 pt-3">
          <p className="text-sm text-muted-foreground">
            Un nuovo STOP mantiene il blocco. La rimozione richiede una nuova
            richiesta di contatto documentata; non riavvia le code annullate e
            non concede consenso marketing.
          </p>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPhone(search.trim());
              setSelected(null);
              setConfirmed(false);
            }}
          >
            <Input
              aria-label="Cerca numero con opposizione"
              placeholder="Numero completo con prefisso"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              disabled={busy}
            />
            <Button type="submit" variant="outline" disabled={busy}>
              Cerca
            </Button>
          </form>
          {q.isPending
            ? <p role="status">Caricamento opposizioni…</p>
            : q.isError
            ? <p role="alert">Impossibile leggere le opposizioni.</p>
            : (
              <>
                {!q.data?.suppressions.length && (
                  <p>Nessuna opposizione trovata.</p>
                )}
                {q.data?.suppressions.map((item) => (
                  <div
                    key={item.recipient_phone}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"
                  >
                    <span>
                      +{item.recipient_phone} · {item.reason} ·{" "}
                      {new Date(item.suppressed_at).toLocaleString("it-IT")}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setSelected(item);
                        setReference("");
                        setConfirmed(false);
                      }}
                    >
                      Registra nuova richiesta per +{item.recipient_phone}
                    </Button>
                  </div>
                ))}
                {q.data?.suppressions.length === 50 && (
                  <p className="text-sm">
                    Mostrate le prime 50 opposizioni. Cerca il numero completo
                    per trovarne un’altra.
                  </p>
                )}
              </>
            )}
          {selected && (
            <div className="space-y-3 rounded border p-3">
              <p>Nuova richiesta di contatto da +{selected.recipient_phone}</p>
              <Label>
                Riferimento della nuova richiesta<Input
                  aria-label="Riferimento della nuova richiesta"
                  value={reference}
                  maxLength={500}
                  disabled={busy}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Data e riferimento della richiesta ricevuta"
                />
              </Label>
              <Label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />Confermo di avere verificato la nuova richiesta di contatto
                del destinatario.
              </Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  disabled={busy || !confirmed || reference.trim().length < 10}
                  onClick={() => void release()}
                >
                  Rimuovi opposizione
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setSelected(null)}
                >
                  Annulla
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
