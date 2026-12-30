import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import App from "./App";
import { holdTabOpen } from "./lib/tabLink";
import "./styles/tokens.css";

// Only the built page: the Vite dev server is stopped by hand.
if (import.meta.env.PROD) holdTabOpen();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
