import { describe, it, expect } from "vitest";
import { formatDisplayOrderNumber } from "../src/types";

describe("formatDisplayOrderNumber", () => {
  it("adds DI-, TA-, and DL- prefixes for daily numbers", () => {
    expect(formatDisplayOrderNumber("001", "dine_in", "D-1")).toBe("DI-001");
    expect(formatDisplayOrderNumber("002", "take_away", "TK-2")).toBe("TA-002");
    expect(formatDisplayOrderNumber("003", "delivery", "DLV-3")).toBe("DL-003");
  });

  it("pads unpadded numeric daily numbers to 3 digits", () => {
    expect(formatDisplayOrderNumber("5", "dine_in", "D-5")).toBe("DI-005");
    expect(formatDisplayOrderNumber("12", "take_away", "TK-12")).toBe("TA-012");
    expect(formatDisplayOrderNumber("1045", "delivery", "DLV-1045")).toBe("DL-1045");
  });

  it("avoids double-prefixing already prefixed daily numbers", () => {
    expect(formatDisplayOrderNumber("DI-001", "dine_in", "D-1")).toBe("DI-001");
    expect(formatDisplayOrderNumber("ta-2", "take_away", "TK-2")).toBe("TA-002");
    expect(formatDisplayOrderNumber("DL-003", "delivery", "DLV-3")).toBe("DL-003");
  });

  it("preserves legacy QRT- identifiers and handles empty daily numbers", () => {
    expect(formatDisplayOrderNumber("QRT-123", "delivery", "DLV-1")).toBe("QRT-123");
    expect(formatDisplayOrderNumber("", "delivery", "DLV-1")).toBe("DLV-1");
    expect(formatDisplayOrderNumber(null, "dine_in", "D-9")).toBe("D-9");
  });
});
