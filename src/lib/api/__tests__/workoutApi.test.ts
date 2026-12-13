import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkoutAPI } from "@/lib/api";

const { mockGetUser, mockInsert, mockSingle } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockInsert: vi.fn(),
  mockSingle: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: mockGetUser,
    },
    from: vi.fn(() => ({
      insert: mockInsert.mockImplementation(() => ({
        select: vi.fn(() => ({
          single: mockSingle,
        })),
      })),
    })),
  },
}));

describe("WorkoutAPI.start", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-456" } } });
    mockSingle.mockResolvedValue({
      data: { id: "session-1", exercise_name: "Workout" },
      error: null,
    });
  });

  it("emits default exercise_name 'Workout', started_at, status, completed_at: null, and auth user_id even when undefined keys are passed", async () => {
    await WorkoutAPI.start({
      exercise_name: undefined,
      started_at: undefined,
      status: undefined,
      user_id: "spoofed-user",
    });

    expect(mockInsert).toHaveBeenCalledTimes(1);
    const [payload] = mockInsert.mock.calls[0] as [Record<string, unknown>];
    expect(payload.user_id).toBe("user-456");
    expect(payload.exercise_name).toBe("Workout");
    expect(payload.status).toBe("in_progress");
    expect(payload.completed_at).toBeNull();
    expect(typeof payload.started_at).toBe("string");
    expect((payload.started_at as string).length).toBeGreaterThan(0);
  });

  it("falls back to trimmed title when exercise_name is empty and preserves explicit non-empty values", async () => {
    await WorkoutAPI.start({
      exercise_name: "   ",
      title: "Leg Day",
      started_at: "2026-12-13T08:00:00.000Z",
    });

    const [firstPayload] = mockInsert.mock.calls[0] as [Record<string, unknown>];
    expect(firstPayload.exercise_name).toBe("Leg Day");
    expect(firstPayload.started_at).toBe("2026-12-13T08:00:00.000Z");

    await WorkoutAPI.start({
      exercise_name: "Squats",
      title: "Lower Body",
    });

    const [secondPayload] = mockInsert.mock.calls[1] as [Record<string, unknown>];
    expect(secondPayload.exercise_name).toBe("Squats");
  });
});
