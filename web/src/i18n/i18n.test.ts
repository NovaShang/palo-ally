import { describe, expect, it } from "vitest";
import { MESSAGES, resolveLang, translate } from "./index";

describe("i18n", () => {
  it("resolves explicit settings language over browser locale", () => {
    expect(resolveLang("en", "zh-CN")).toBe("en");
    expect(resolveLang("zh", "en-US")).toBe("zh");
    expect(resolveLang("", "en-US")).toBe("en");
    expect(resolveLang("", "zh-Hans-CN")).toBe("zh");
    expect(resolveLang(undefined, "ja-JP")).toBe("zh");
  });

  it("interpolates template parameters cleanly", () => {
    expect(translate("zh", "topbar.tab.pendingCount", { n: 3 })).toBe("等你 (3)");
    expect(translate("en", "topbar.tab.pendingCount", { n: 3 })).toBe("Waiting (3)");
    expect(translate("en", "settings.hostVersion", { ver: "v0.1.24" })).toBe("Host v0.1.24");
  });

  it("keeps exact key parity between zh and en dictionaries", () => {
    const zhKeys = Object.keys(MESSAGES.zh).sort();
    const enKeys = Object.keys(MESSAGES.en).sort();
    expect(enKeys).toEqual(zhKeys);
  });
});
