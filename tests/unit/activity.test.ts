import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasNewActivity, markSeen, readSeen } from "../../src/lib/activity";
import { relativeDate } from "../../src/lib/client";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  };
}

describe("new project activity", () => {
  beforeEach(() => vi.stubGlobal("localStorage", memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it("flags only projects that changed after the version this browser displayed", () => {
    const project = { id: "p1", updatedAt: "2026-12-09T10:00:00.000Z" };
    // A project never opened here has no signal: the first visit is not "new".
    expect(hasNewActivity(readSeen("u1"), project)).toBe(false);
    markSeen("u1", "p1", project.updatedAt);
    expect(hasNewActivity(readSeen("u1"), project)).toBe(false);
    expect(
      hasNewActivity(readSeen("u1"), { ...project, updatedAt: "2026-12-09T10:05:00.000Z" }),
    ).toBe(true);
    // Seen records are kept per person.
    expect(readSeen("u2")).toEqual({});
  });

  it("ignores malformed storage and keeps the most recent projects only", () => {
    localStorage.setItem("repere.seen.v1:u1", "[1,2]");
    expect(readSeen("u1")).toEqual({});
    localStorage.setItem("repere.seen.v1:u1", '{"p1":"2026-12-09T10:00:00.000Z","p2":42}');
    expect(readSeen("u1")).toEqual({ p1: "2026-12-09T10:00:00.000Z" });
    for (let index = 0; index < 305; index++)
      markSeen("u1", `project-${index}`, "2026-12-09T10:00:00.000Z");
    const seen = readSeen("u1");
    expect(Object.keys(seen)).toHaveLength(300);
    expect(seen["project-304"]).toBeDefined();
    expect(seen["project-0"]).toBeUndefined();
  });

  it("degrades to no signal when storage is unavailable", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(() => markSeen("u1", "p1", "2026-12-09T10:00:00.000Z")).not.toThrow();
    expect(readSeen("u1")).toEqual({});
  });
});

describe("relative dates", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T12:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("uses minutes during the first hour", () => {
    expect(relativeDate("2026-12-09T11:59:40.000Z", "en")).toBe("now");
    expect(relativeDate("2026-12-09T11:30:00.000Z", "en")).toBe("30 minutes ago");
    expect(relativeDate("2026-12-09T11:30:00.000Z", "fr")).toBe("il y a 30 minutes");
    expect(relativeDate("2026-12-09T09:00:00.000Z", "en")).toBe("3 hours ago");
  });
});
