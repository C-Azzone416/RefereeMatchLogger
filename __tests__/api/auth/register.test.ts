import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/db", () => ({
  db: { user: { findUnique: vi.fn(), create: vi.fn() } },
}));

vi.mock("@/lib/verification", () => ({ issueVerificationCode: vi.fn() }));

vi.mock("bcryptjs", () => ({ default: { hash: vi.fn(async () => "hash") } }));

import { POST } from "@/app/api/auth/register/route";
import { db } from "@/lib/db";

const valid = { name: "Jane Ref", email: "Jane@Example.com", password: "password123" };

function request(body: string) {
  return new NextRequest("http://localhost/api/auth/register", { method: "POST", body });
}

describe("POST /api/auth/register validation", () => {
  beforeEach(() => {
    vi.mocked(db.user.create).mockReset().mockResolvedValue({ id: "u-1", email: "jane@example.com" } as never);
  });

  it.each([
    ["{not json", "Invalid request body"],
    ["null", "Invalid request body"],
    [JSON.stringify({ ...valid, name: "" }), "Name, email, and password required"],
    [JSON.stringify({ ...valid, email: "jane" }), "Invalid email address"],
    [JSON.stringify({ ...valid, password: "short" }), "Password must be at least 8 characters"],
    [JSON.stringify({ ...valid, password: 123456789 }), "Name, email, and password required"],
  ])("rejects %s", async (body, error) => {
    const res = await POST(request(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(error);
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it.each(["o&m@example.com", "a=b@example.com"])("accepts the valid address %s", async (email) => {
    const res = await POST(request(JSON.stringify({ ...valid, email })));
    expect(res.status).toBe(200);
  });

  it("creates an account from a valid body", async () => {
    const res = await POST(request(JSON.stringify(valid)));
    expect(res.status).toBe(200);
    expect(vi.mocked(db.user.create).mock.calls[0][0].data.email).toBe("jane@example.com");
  });
});
