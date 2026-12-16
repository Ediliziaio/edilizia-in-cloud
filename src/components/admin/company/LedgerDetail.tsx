import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
export function LedgerDetail({
  columns,
  values,
  onClose,
}: {
  columns: string[];
  values?: string[];
  onClose: () => void;
}) {
  return (
    <Dialog
      open={!!values}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      {values && (
        <DialogContent className="max-h-[80dvh] overflow-auto [overflow-wrap:anywhere]">
          <DialogTitle className="pr-6">{values[0]}</DialogTitle>
          <DialogDescription>{values[values.length - 1]}</DialogDescription>
          <dl className="divide-y text-sm">
            {columns.slice(1, -1).map((c, i) => (
              <div
                key={c}
                className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 py-2"
              >
                <dt className="text-muted-foreground">{c}</dt>
                <dd className="whitespace-pre-wrap">{values[i + 1]}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      )}
    </Dialog>
  );
}
