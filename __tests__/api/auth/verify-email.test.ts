import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockSave } = vi.hoisted(() => ({ mockSave: vi.fn() }));

vi.mock("@/lib/session", () => ({ getSession: vi.fn(async () => ({ save: mockSave })) }));
vi.mock("@/lib/db", () => ({
  db: { user: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() } },
}));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: vi.fn() }));

import { POST } from "@/app/api/auth/verify-email/route";
import { hashCode } from "@/lib/verification";
import { db } from "@/lib/db";

const user = {
  id: "user-1",
  name: "Ref",
  emailVerified: false,
  emailVerificationCode: hashCode("123456"),
  emailVerificationExpiry: new Date(Date.now() + 60_000),
  emailVerificationAttempts: 0,
};

function verify(code: string) {
  return POST(
    new NextRequest("http://localhost/api/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ email: "a@example.com", code }),
    })
  );
}

describe("POST /api/auth/verify-email", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.user.findUnique).mockReset().mockResolvedValue(user as any);
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 1 });
  });

  it("counts the attempt against the code it read, up to the limit", async () => {
    const res = await verify("000000");

    expect(res.status).toBe(400);
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: "user-1",
        emailVerificationCode: user.emailVerificationCode,
        emailVerificationAttempts: { lt: 3 },
      },
      data: { emailVerificationAttempts: { increment: 1 } },
    });
  });

  it("verifies a correct code", async () => {
    const res = await verify("123456");

    expect(res.status).toBe(200);
    expect(mockSave).toHaveBeenCalled();
  });

  it("refuses even the correct code once the attempts are used up", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({ ...user, emailVerificationAttempts: 3 } as any);

    const res = await verify("123456");

    expect(await res.json()).toMatchObject({ tooManyAttempts: true });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("does not verify when a concurrent request used the last attempt", async () => {
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 0 });

    const res = await verify("123456");

    expect(await res.json()).toMatchObject({ tooManyAttempts: true });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("does not verify a code that has been replaced", async () => {
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 0 });
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce(user as any)
      .mockResolvedValueOnce({ ...user, emailVerificationCode: hashCode("654321") } as any);

    const res = await verify("123456");

    expect((await res.json()).error).toMatch(/replaced/);
    expect(db.user.update).not.toHaveBeenCalled();
  });
});
