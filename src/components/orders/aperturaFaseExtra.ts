import { createContext } from "react";

export const AperturaFaseExtra = createContext<((id: string) => void) | undefined>(undefined);
