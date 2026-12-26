import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// --- Mocks ---

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

const mockSave = vi.fn();

vi.mock("@/lib/session", () => ({
  getSession: mockGetSession,
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock("bcryptjs", () => ({
  default: {
    compare: vi.fn(),
  },
}));

import { POST } from "@/app/api/auth/login/route";
import { db } from "@/lib/db";
import bcrypt from "bcryptjs";

// --- Helpers ---

function makeRequest(body: object) {
  return new NextRequest("http://localhost/api/auth/login", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

const mockUser = {
  id: "user-1",
  email: "jane@example.com",
  passwordHash: "hashed_password",
  name: "Jane Ref",
  emailVerified: true,
};

// --- Tests ---

describe("POST /api/auth/login", () => {
  beforeEach(() => {
    vi.mocked(db.user.findUnique).mockReset();
    vi.mocked(bcrypt.compare).mockReset();
    mockSave.mockReset();
    mockGetSession.mockResolvedValue({ save: mockSave } as ReturnType<typeof mockGetSession>);
  });

  it("returns 400 when email is missing", async () => {
    const res = await POST(makeRequest({ password: "secret123" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/required/i);
  });

  it("returns 400 when password is missing", async () => {
    const res = await POST(makeRequest({ email: "jane@example.com" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/required/i);
  });

  it("returns 401 when user is not found", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(null);
    const res = await POST(makeRequest({ email: "nobody@example.com", password: "secret" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/invalid email or password/i);
  });

  it("returns 401 when password is incorrect", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(mockUser as any);
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);
    const res = await POST(makeRequest({ email: "jane@example.com", password: "wrongpass" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/invalid email or password/i);
  });

  it("uses the same error message for wrong user vs wrong password (prevents user enumeration)", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(null);
    const res1 = await POST(makeRequest({ email: "nobody@example.com", password: "secret" }));
    const body1 = await res1.json();

    vi.mocked(db.user.findUnique).mockResolvedValue(mockUser as any);
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);
    const res2 = await POST(makeRequest({ email: "jane@example.com", password: "wrongpass" }));
    const body2 = await res2.json();

    expect(body1.error).toBe(body2.error);
  });

  it("returns 403 when email is not verified", async () => {
    const unverifiedUser = { ...mockUser, emailVerified: false };
    vi.mocked(db.user.findUnique).mockResolvedValue(unverifiedUser as any);
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    const res = await POST(makeRequest({ email: "jane@example.com", password: "correct" }));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.emailVerified).toBe(false);
  });

  it("returns 200 and saves session on valid login", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(mockUser as any);
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    const session = { save: mockSave } as any;
    mockGetSession.mockResolvedValue(session);

    const res = await POST(makeRequest({ email: "jane@example.com", password: "correct" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(session.userId).toBe("user-1");
    expect(session.userName).toBe("Jane Ref");
    expect(mockSave).toHaveBeenCalledOnce();
  });

  it("looks up user by lowercased email", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(null);
    await POST(makeRequest({ email: "JANE@EXAMPLE.COM", password: "secret" }));
    expect(db.user.findUnique).toHaveBeenCalledWith({
      where: { email: "jane@example.com" },
    });
  });
});
