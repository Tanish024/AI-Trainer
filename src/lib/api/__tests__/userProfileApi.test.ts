import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileAPI } from "@/lib/api";

const { mockGetUser, mockUpload, mockGetPublicUrl, mockUpdateSingle } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockUpload: vi.fn(),
  mockGetPublicUrl: vi.fn(),
  mockUpdateSingle: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: mockGetUser,
    },
    storage: {
      from: vi.fn(() => ({
        upload: mockUpload,
        getPublicUrl: mockGetPublicUrl,
      })),
    },
    from: vi.fn(() => ({
      update: vi.fn(() => ({
        eq: vi.fn(() => ({
          select: vi.fn(() => ({
            single: mockUpdateSingle,
          })),
        })),
      })),
    })),
  },
}));

describe("ProfileAPI.uploadAvatar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl.mockImplementation((path: string) => ({
      data: { publicUrl: `https://cdn.example.com/storage/v1/object/public/avatars/${path}` },
    }));
    mockUpdateSingle.mockImplementation(async () => ({
      data: { id: "user-123", avatar_url: "ok" },
      error: null,
    }));
  });

  it("uploads to <userId>/<timestamp>.<ext> inside avatars bucket without doubling avatars/ prefix", async () => {
    const file = new File(["img"], "My.Avatar.JPEG", { type: "image/jpeg" });
    await ProfileAPI.uploadAvatar(file);

    expect(mockUpload).toHaveBeenCalledTimes(1);
    const [uploadedPath, uploadedFile] = mockUpload.mock.calls[0] as [string, File];
    expect(uploadedFile).toBe(file);
    expect(uploadedPath).toMatch(/^user-123\/\d+\.jpeg$/);
    expect(uploadedPath.startsWith("avatars/")).toBe(false);

    expect(mockGetPublicUrl).toHaveBeenCalledWith(uploadedPath);
  });

  it("falls back to safe png extension when file extension is missing or unsupported", async () => {
    const weirdFile = new File(["img"], "avatar_without_valid_ext.exe", {
      type: "application/octet-stream",
    });
    await ProfileAPI.uploadAvatar(weirdFile);

    const [uploadedPath] = mockUpload.mock.calls[0] as [string];
    expect(uploadedPath).toMatch(/^user-123\/\d+\.png$/);
    expect(mockGetPublicUrl).toHaveBeenCalledWith(uploadedPath);
  });
});
