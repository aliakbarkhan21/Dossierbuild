import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";

import "../src/styles/tokens.css";
import "../src/browser/browser.css";
import { BrowserApp } from "../src/browser/BrowserApp";
import { currentMode } from "../src/lib/theme";
import { useEditor } from "../src/browser/editor";

document.documentElement.classList.toggle("dark", currentMode() === "dark");
void useEditor.getState().open();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      <BrowserApp />
    </HashRouter>
  </StrictMode>,
);
