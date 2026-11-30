import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
/* Cyrillic + Cyrillic-ext (Ө/Ү) for Mongolian UI — DM Sans is Latin-only. */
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
import "./mementos-design.css";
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
