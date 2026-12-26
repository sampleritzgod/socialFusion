import { describe, expect, it } from "vitest";
import { mainNav } from "@/config/navigation";

describe("mainNav configuration", () => {
  it("exposes strictly the four core MVP destinations in order", () => {
    expect(mainNav.map((item) => ({ title: item.title, href: item.href }))).toEqual([
      { title: "Overview", href: "/dashboard" },
      { title: "Publish", href: "/posts" },
      { title: "Calendar", href: "/calendar" },
      { title: "Channels", href: "/accounts" },
    ]);
  });

  it("does not expose removed or deferred destinations", () => {
    const titles = mainNav.map((item) => item.title.toLowerCase());
    expect(titles).not.toContain("team");
    expect(titles).not.toContain("settings");
    expect(titles).not.toContain("analytics");
    expect(titles).not.toContain("media library");
  });
});
