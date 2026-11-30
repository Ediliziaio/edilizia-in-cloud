import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import MobilePreview from "../../src/mobile-v1/App";
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <MobilePreview />
    </BrowserRouter>
  </React.StrictMode>,
);
