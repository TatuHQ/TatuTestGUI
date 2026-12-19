import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MantineProvider } from "@mantine/core";
import { BrowserRouter } from "react-router";
import "@mantine/core/styles.css";
import { App } from "./App.js";
import { colorSchemeManager } from "./app/colorScheme.js";
import { theme } from "./theme.js";
import "./styles.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element not found");
}

createRoot(root).render(
  <StrictMode>
    {/* `colorSchemeManager` persists the scheme under
        `mantine-color-scheme-value` so a choice survives the reload; with
        nothing stored the provider falls back to `defaultColorScheme`, the same
        light default `ThemeToggle` uses before it reads the OS preference (#270).
        The manager is the shared instance from `app/colorScheme.ts`, so the
        provider and the toggle write one key through one adapter. */}
    <MantineProvider
      theme={theme}
      colorSchemeManager={colorSchemeManager}
      defaultColorScheme="light"
    >
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </MantineProvider>
  </StrictMode>,
);
