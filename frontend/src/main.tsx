import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
/* Inter (Latin UI) + Noto Sans Cyrillic/ext for Mongolian Ө/Ү/Ё. */
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/noto-sans/cyrillic-400.css";
import "@fontsource/noto-sans/cyrillic-500.css";
import "@fontsource/noto-sans/cyrillic-600.css";
import "@fontsource/noto-sans/cyrillic-700.css";
import "@fontsource/noto-sans/cyrillic-ext-400.css";
import "@fontsource/noto-sans/cyrillic-ext-500.css";
import "@fontsource/noto-sans/cyrillic-ext-600.css";
import "@fontsource/noto-sans/cyrillic-ext-700.css";
import "@fontsource-variable/bricolage-grotesque/wght.css";
import { App } from "./App";
import "./styles.css";
import "./typography.css";
import "./components/soft-typography.css";
import "./mementos-design.css";
import "./responsive-shell.css";
import "./components/workspace-refinement.css";
import "./components/complete-themes.css";
import "./components/final-workspace-polish.css";
import "./components/overlay-polish.css";
import "./components/global-polish.css";
import { AppearanceProvider } from "./appearance";
import { LocaleProvider } from "./lib/i18n";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <LocaleProvider>
        <AppearanceProvider>
          <App />
        </AppearanceProvider>
      </LocaleProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

/* Installable standalone shell; SW never caches auth/API/session data. */
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}
