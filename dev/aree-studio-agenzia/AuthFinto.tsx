import { createContext } from "react";
const auth = {
  user: { id: "demo", email: "demo@esempio.it" }, role: "accountant", isLoading: false, multiCompanyAccesses: [] as unknown[],
  signOut: async () => {},
  switchMultiCompany: async (id: string) => { sessionStorage.setItem("multi_company_selected", id); },
};
export const AuthContext = createContext(auth);
export const useAuth = () => auth;
export const useAuthSelector = <T,>(s: (a: typeof auth) => T) => s(auth);
export const useAuthUser = () => auth;
