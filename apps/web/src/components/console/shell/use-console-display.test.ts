import { describe, expect, it } from "vitest";
import {
  DEFAULT_DISPLAY,
  UNDERSCAN_VALUE,
  UI_SCALE_VALUE,
  cycleValue,
  underscanLabel,
  uiScaleLabel,
  type UiScale,
} from "./use-console-display";

describe("console display settings (M5.2)", () => {
  it("ships the 100 % scale and the 5 % band", () => {
    expect(DEFAULT_DISPLAY).toEqual({ uiScale: "standard", underscan: "standard" });
    expect(UI_SCALE_VALUE.standard).toBe(1);
    expect(UNDERSCAN_VALUE.standard).toBe(5);
    expect(uiScaleLabel("standard")).toBe("100%");
    expect(underscanLabel("wide")).toBe("7%");
  });

  it("cycles and wraps the two choices", () => {
    const order: readonly UiScale[] = ["compact", "standard", "large"];
    expect(cycleValue(order, "compact", 1)).toBe("standard");
    expect(cycleValue(order, "large", 1)).toBe("compact");
    expect(cycleValue(order, "compact", -1)).toBe("large");
  });
});
