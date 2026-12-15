import { describe, expect, it } from "vitest";
import enMessages from "../messages/en.json";
import ruMessages from "../messages/ru.json";
import uzMessages from "../messages/uz.json";

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      keys.push(...collectLeafKeys(value as Record<string, unknown>, fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys.sort();
}

describe("next-intl message dictionaries", () => {
  it("keeps exact key parity across uz.json, ru.json, and en.json", () => {
    const uzKeys = collectLeafKeys(uzMessages);
    const ruKeys = collectLeafKeys(ruMessages);
    const enKeys = collectLeafKeys(enMessages);
    expect(uzKeys).toEqual(ruKeys);
    expect(uzKeys).toEqual(enKeys);
  });
});
