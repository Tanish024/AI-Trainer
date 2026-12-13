import { afterEach, describe, expect, it } from "vitest";
import { getAvailableThemes, getMapOptions } from "@/config/mapConfig";

describe("mapConfig", () => {
  const originalGoogle = (globalThis as { google?: unknown }).google;

  afterEach(() => {
    if (originalGoogle === undefined) {
      delete (globalThis as { google?: unknown }).google;
    } else {
      Object.defineProperty(globalThis, "google", {
        value: originalGoogle,
        configurable: true,
        writable: true,
      });
    }
  });

  it("executes getMapOptions without ReferenceError when google global is undefined", () => {
    delete (globalThis as { google?: unknown }).google;

    const options = getMapOptions("fitness", { defaultZoom: 12 });
    expect(options.mapTypeId).toBe("roadmap");
    expect(options.zoom).toBe(12);
    expect(getAvailableThemes().length).toBeGreaterThan(0);
  });

  it("uses google.maps.MapTypeId.ROADMAP when Google Maps global is loaded", () => {
    Object.defineProperty(globalThis, "google", {
      value: {
        maps: {
          MapTypeId: {
            ROADMAP: "custom-roadmap-id",
          },
        },
      },
      configurable: true,
      writable: true,
    });

    const options = getMapOptions("dark");
    expect(options.mapTypeId).toBe("custom-roadmap-id");
  });
});
