import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({ db: { user: { updateMany: vi.fn() } } }));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: vi.fn() }));

import { issueVerificationCode, hashCode } from "@/lib/verification";
import { db } from "@/lib/db";
import { sendVerificationEmail } from "@/lib/email";

describe("issueVerificationCode", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("stores the hash of the code it emails and resets the attempts", async () => {
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 1 });

    expect(await issueVerificationCode("user-1", "a@example.com")).toBe(true);

    // The cooldown has to be part of the update to hold under concurrent requests.
    expect(vi.mocked(db.user.updateMany).mock.calls[0][0].where).toEqual({
      id: "user-1",
      OR: [
        { emailVerificationSentAt: null },
        { emailVerificationSentAt: { lte: expect.any(Date) } },
      ],
    });
    const code = vi.mocked(sendVerificationEmail).mock.calls[0][1];
    expect(vi.mocked(db.user.updateMany).mock.calls[0][0].data).toMatchObject({
      emailVerificationCode: hashCode(code),
      emailVerificationAttempts: 0,
    });
  });

  it("sends nothing within the cooldown", async () => {
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 0 });

    expect(await issueVerificationCode("user-1", "a@example.com")).toBe(false);
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("drops the code and releases the cooldown when the email fails", async () => {
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(sendVerificationEmail).mockRejectedValue(new Error("smtp down"));

    await expect(issueVerificationCode("user-1", "a@example.com")).rejects.toThrow("smtp down");
    expect(vi.mocked(db.user.updateMany).mock.calls[1][0].data).toEqual({
      emailVerificationCode: null,
      emailVerificationExpiry: null,
      emailVerificationSentAt: null,
    });
  });
});
