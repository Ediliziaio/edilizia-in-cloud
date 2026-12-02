import { createContext } from "react";

/** Unico punto di download nella toolbar; la vista mantiene il controllo dei propri filtri. */
export const PresenzeDownloadContext = createContext<HTMLElement | null>(null);
