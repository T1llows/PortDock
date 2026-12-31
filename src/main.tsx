import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/theme.css";
import "./styles/app.css";
import "./styles/animations.css";
import "./styles/mobile.css";
import { I18nProvider, applyCachedLanguage } from "./i18n";
import { applyCachedAppearance } from "./theme/theme";

// Apply the last known theme and language before the first paint.
applyCachedAppearance();
applyCachedLanguage();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>,
);
