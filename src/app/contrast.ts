/**
 * WCAG contrast math for the design reference page (#232).
 *
 * These are exact copies of `hexToRgb`, `relativeLuminance` and
 * `contrastRatio` from the pair table `src/styles.test.ts` enforces at build
 * time: the same 3-digit hex expansion, the same linearisation, the same
 * `(lighter + 0.05) / (darker + 0.05)`. The page reads the token VALUES out
 * of `src/styles.css` at runtime and computes with this module, so a displayed
 * ratio is the same number the test suite enforces — there is no second copy
 * of the math that can drift, and no hard-coded hex anywhere.
 */

/** WCAG 2.1 SC 1.4.3 bar for ordinary text. The app paints at 11–13px, so
 *  every pairing is held to this, never the 3:1 large-text exemption. */
export const AA_TEXT_RATIO = 4.5;

export function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  const expanded =
    value.length === 3
      ? value
          .split("")
          .map((char) => char + char)
          .join("")
      : value;
  const num = Number.parseInt(expanded, 16);
  if (!/^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(hex) || Number.isNaN(num)) {
    throw new Error(`not a hex colour: ${hex}`);
  }
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function relativeLuminance(hex: string): number {
  const channels = hexToRgb(hex).map((byte) => byte / 255);
  const linear = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const first = relativeLuminance(fgHex);
  const second = relativeLuminance(bgHex);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/** True when a ratio reaches the ordinary-text bar. */
export function meetsAaText(ratio: number): boolean {
  return ratio >= AA_TEXT_RATIO;
}
