import altezzeDelTelefono from "./scripts/altezzeDelTelefono.mjs";

export default {
  plugins: [(await import("tailwindcss")).default(), altezzeDelTelefono(), (await import("autoprefixer")).default()],
};
