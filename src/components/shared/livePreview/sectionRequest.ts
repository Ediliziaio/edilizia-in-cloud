import { createContext, useContext } from "react";

// A second click on the current page does not change the URL or activeSection.
export const SectionRequest = createContext(0);
export const useSectionRequest = () => useContext(SectionRequest);
