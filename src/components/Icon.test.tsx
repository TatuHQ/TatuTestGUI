import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  ChartIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClipboardIcon,
  ClockIcon,
  FileIcon,
  FolderIcon,
  MenuIcon,
  PlayIcon,
  SettingsIcon,
  TargetIcon,
  WarningIcon,
} from "./Icon.js";

const icons = {
  ChartIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClipboardIcon,
  ClockIcon,
  FileIcon,
  FolderIcon,
  MenuIcon,
  PlayIcon,
  SettingsIcon,
  TargetIcon,
  WarningIcon,
} as const;

describe("Icon set", () => {
  it.each(Object.keys(icons))("%s renders an SVG", (name) => {
    const Icon = icons[name as keyof typeof icons];
    const { container } = render(<Icon />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
  });

  it("keeps decorative icons hidden from assistive technology", () => {
    const { container } = render(<ClipboardIcon />);
    expect(container.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("promotes a titled icon to an image with an accessible name", () => {
    render(<WarningIcon title="Danger" />);
    const svg = document.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute("role", "img");
    expect(svg).not.toHaveAttribute("aria-hidden");
  });
});
