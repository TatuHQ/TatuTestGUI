import { useEffect, useState } from "react";
import { useMantineColorScheme } from "@mantine/core";
import {
  resolveInitialTheme,
  writeStoredTheme,
  type Theme,
} from "./colorScheme.js";

/**
 * The theme toggle (#188), mounted in the shell header (#270) and on `/design`.
 *
 * Dark is two layers and one click has to move both (#246): `theme` below is
 * the single source of truth, and the effect writes it to the custom token
 * layer (`data-theme` + `tatu-theme`) and pushes the same value into Mantine
 * (`data-mantine-color-scheme` + `mantine-color-scheme-value`). The two
 * attributes therefore cannot disagree — which is what a real dark render
 * needs, Mantine's palette keys off its own attribute alone.
 *
 * `useMantineColorScheme()` requires a `MantineProvider` in the tree; `main.tsx`
 * mounts one above the app and hands it the shared `colorSchemeManager`.
 */
export function ThemeToggle() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const [theme, setTheme] = useState<Theme>(resolveInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    writeStoredTheme(theme);

    // Mantine can lag behind: on a first visit the OS preference resolves here
    // while the provider still holds its light default, so without this the
    // tokens go dark and the Mantine palette does not. Writing it through the
    // manager is also what makes the choice survive the reload (#270).
    if (colorScheme !== theme) {
      setColorScheme(theme);
    }
  }, [theme, colorScheme, setColorScheme]);

  const toggle = () => {
    setTheme((current) => (current === "light" ? "dark" : "light"));
  };

  return (
    <button
      type="button"
      className="btn btn-ghost theme-toggle"
      onClick={toggle}
      aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
      title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
    >
      {theme === "light" ? "🌙" : "☀️"}
    </button>
  );
}
