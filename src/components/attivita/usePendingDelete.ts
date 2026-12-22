import { useEffect, useRef } from "react";
import { toast } from "sonner";

// Cancella solo se la stessa sessione è ancora sulla pagina al termine della finestra.
export function usePendingDelete(scope: string) {
  const timers = useRef(
    new Map<string, { timer: number; toastId: string | number }>(),
  );
  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach((item) => {
        clearTimeout(item.timer);
        toast.dismiss(item.toastId);
      });
      active.clear();
    };
  }, [scope]);
  return (id: string, remove: () => void) => {
    if (timers.current.has(id)) return;
    const timer = window.setTimeout(() => {
      timers.current.delete(id);
      remove();
    }, 15000);
    const toastId = toast("Eliminazione tra 15 secondi", {
      description: "Se lasci questa pagina l’eliminazione viene annullata.",
      duration: 15000,
      action: {
        label: "Annulla",
        onClick: () => {
          clearTimeout(timer);
          timers.current.delete(id);
        },
      },
    });
    timers.current.set(id, { timer, toastId });
  };
}
