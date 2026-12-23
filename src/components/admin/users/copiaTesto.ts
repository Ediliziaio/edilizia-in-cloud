import { toast } from "sonner";

export async function copiaTesto(testo: string, cosa: string) {
  try {
    await navigator.clipboard.writeText(testo);
    toast.success(`${cosa} copiato`);
  } catch {
    toast.error("Copia non riuscita", { description: "Seleziona il testo e copialo a mano." });
  }
}
