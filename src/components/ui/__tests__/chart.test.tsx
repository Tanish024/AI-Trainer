// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactNode }) => <>{children}</>,
  };
});

describe("ChartTooltipContent", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders numeric 0 values inside the formatted tabular numeric span", async () => {
    await act(async () => {
      root.render(
        <ChartContainer
          config={{
            workouts: { label: "Workouts", color: "#22c55e" },
            calories: { label: "Calories", color: "#3b82f6" },
          }}
        >
          <ChartTooltipContent
            active={true}
            payload={[
              {
                name: "workouts",
                dataKey: "workouts",
                value: 0,
                color: "#22c55e",
                payload: { workouts: 0 },
              },
              {
                name: "calories",
                dataKey: "calories",
                value: undefined,
                color: "#3b82f6",
                payload: {},
              },
            ]}
          />
        </ChartContainer>
      );
    });

    const spans = Array.from(container.querySelectorAll("span.tabular-nums"));
    expect(spans).toHaveLength(1);
    expect(spans[0].textContent).toBe("0");
  });
});
