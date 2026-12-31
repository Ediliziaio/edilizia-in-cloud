import {copyLocale} from "./copyLocale";
// Configurazione limitata alle schermate del laboratorio per ridurre la memoria del server locale.
import { defineConfig, type UserConfigFn } from "vite";
import tailwind from "tailwindcss";
import autoprefixer from "autoprefixer";
import tema from "../../tailwind.config";
import principale from "../../vite.config";

export default defineConfig(async (env) => {
 const config=await (principale as UserConfigFn)(env);
 return {
  ...config,
  plugins:[copyLocale(),...(config.plugins||[])],
  css:{...config.css,postcss:{plugins:[tailwind({...tema,content:[
   "./src/modules/servizi/**/*.{ts,tsx}",
   "./src/components/{ui,layouts,shared,layout,azienda,admin}/**/*.{tsx,ts}",
   "./src/{App,main}.tsx","./src/config/*.{ts,tsx}","./src/pages/{azienda,admin}/*Layout.tsx",
  ]}),autoprefixer()]}},
 };
});
