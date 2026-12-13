// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { format, subDays } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProgressPage from "@/pages/Progress";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface MockSessionRow {
  id: string;
  exercise_name: string | null;
  title: string | null;
  completed_at: string | null;
  started_at: string | null;
  created_at: string | null;
}

const { mockNavigate, mockGetSession, mockLimit, mockEq, capturedCharts } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockGetSession: vi.fn(),
  mockLimit: vi.fn(),
  mockEq: vi.fn(),
  capturedCharts: {
    daily: [] as Array<{ date: string; sessions: number }>,
    dist: [] as Array<{ name: string; value: number }>,
  },
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("@/integrations/supabase/client", () => {
  const queryChain = {
    select: vi.fn(() => queryChain),
    eq: mockEq.mockImplementation(() => queryChain),
    or: vi.fn(() => queryChain),
    order: vi.fn(() => queryChain),
    limit: mockLimit,
  };
  return {
    supabase: {
      auth: {
        getSession: mockGetSession,
      },
      from: vi.fn(() => queryChain),
    },
  };
});

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children?: ReactNode }) =>
    createElement("div", { "data-testid": "responsive-container" }, children),
  LineChart: ({ data, children }: { data?: Array<{ date: string; sessions: number }>; children?: ReactNode }) => {
    capturedCharts.daily = data ?? [];
    return createElement("div", { "data-testid": "line-chart" }, children);
  },
  PieChart: ({ children }: { children?: ReactNode }) =>
    createElement("div", { "data-testid": "pie-chart" }, children),
  Pie: ({ data }: { data?: Array<{ name: string; value: number }> }) => {
    capturedCharts.dist = data ?? [];
    return createElement("div", { "data-testid": "pie-series" });
  },
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  Line: () => null,
  Cell: () => null,
  Legend: () => null,
}));

describe("ProgressPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    capturedCharts.daily = [];
    capturedCharts.dist = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function renderAndFlush() {
    await act(async () => {
      root.render(createElement(ProgressPage));
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it("prompts unauthenticated visitors to sign in", async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });

    await renderAndFlush();

    expect(container.textContent).toContain("Not authenticated");
    const signInBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Sign In")
    );
    expect(signInBtn).toBeDefined();

    await act(async () => {
      signInBtn!.click();
    });
    expect(mockNavigate).toHaveBeenCalledWith("/auth");
  });

  it("buckets sessions into local calendar days across the 28-day window using completed_at precedence", async () => {
    const today = new Date();
    const yesterday = subDays(today, 1);

    // Local start-of-day and end-of-day timestamps ensure bucketing always matches local calendar day
    const todayCompleted = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      0,
      10,
      0
    ).toISOString();

    const yesterdayStarted = new Date(
      yesterday.getFullYear(),
      yesterday.getMonth(),
      yesterday.getDate(),
      23,
      50,
      0
    ).toISOString();

    // completed_at must win over created_at when both exist
    const rows: MockSessionRow[] = [
      {
        id: "s1",
        exercise_name: "Squats",
        title: null,
        completed_at: todayCompleted,
        started_at: yesterdayStarted,
        created_at: yesterdayStarted,
      },
      {
        id: "s2",
        exercise_name: null,
        title: "Push-Ups",
        completed_at: null,
        started_at: yesterdayStarted,
        created_at: todayCompleted,
      },
      {
        id: "s3",
        exercise_name: "Squats",
        title: null,
        completed_at: null,
        started_at: null,
        created_at: todayCompleted,
      },
    ];

    mockGetSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } } });
    mockLimit.mockResolvedValue({ data: rows, error: null });

    await renderAndFlush();

    expect(capturedCharts.daily).toHaveLength(28);

    const todayLabel = format(today, "MMM d");
    const yesterdayLabel = format(yesterday, "MMM d");
    const todayPoint = capturedCharts.daily.find((d) => d.date === todayLabel);
    const yesterdayPoint = capturedCharts.daily.find((d) => d.date === yesterdayLabel);

    expect(todayPoint?.sessions).toBe(2);
    expect(yesterdayPoint?.sessions).toBe(1);

    // Unpopulated days must be zero-filled
    const totalBucketed = capturedCharts.daily.reduce((sum, pt) => sum + pt.sessions, 0);
    expect(totalBucketed).toBe(3);

    expect(capturedCharts.dist).toEqual([
      { name: "Squats", value: 2 },
      { name: "Push-Ups", value: 1 },
    ]);
    expect(mockEq).toHaveBeenCalledWith("status", "completed");
  });

  it("displays an error message when loading workout_sessions fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockGetSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } } });
    mockLimit.mockResolvedValue({ data: null, error: new Error("Query timeout") });

    await renderAndFlush();

    expect(errSpy).toHaveBeenCalled();
    expect(container.textContent).toContain("Query timeout");
  });
});
