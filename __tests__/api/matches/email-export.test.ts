import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// --- Mocks ---

const { mockGetSession, mockSendMatchReportEmail } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockSendMatchReportEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/session", () => ({
  getSession: mockGetSession,
}));

vi.mock("@/lib/db", () => ({
  db: {
    match: {
      findFirst: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock("@/lib/email", () => ({
  sendMatchReportEmail: mockSendMatchReportEmail,
}));

import { POST } from "@/app/api/matches/[id]/export/email/route";
import { db } from "@/lib/db";

// --- Helpers ---

const MATCH_ID = "match-xyz";
const SESSION_USER_ID = "user-1";
const params = Promise.resolve({ id: MATCH_ID });

function authSession() {
  mockGetSession.mockResolvedValue({ userId: SESSION_USER_ID });
}

function unauthSession() {
  mockGetSession.mockResolvedValue({ userId: undefined });
}

function postRequest(body: object) {
  return new NextRequest(`http://localhost/api/matches/${MATCH_ID}/export/email`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

const matchData = {
  id: MATCH_ID,
  userId: SESSION_USER_ID,
  homeTeam: "Red FC",
  awayTeam: "Blue United",
  events: [],
};

const userData = {
  name: "Jane Ref",
  badgeNumber: "12345",
  currentGrade: "Grade 8",
  state: "CA",
};

// --- Tests ---

describe("POST /api/matches/[id]/export/email", () => {
  beforeEach(() => {
    vi.mocked(db.match.findFirst).mockReset();
    vi.mocked(db.user.findUnique).mockReset();
    mockSendMatchReportEmail.mockClear();
  });

  it("returns 401 when not authenticated", async () => {
    unauthSession();
    const res = await POST(postRequest({ to: "coach@example.com" }), { params });
    expect(res.status).toBe(401);
  });

  it("returns 400 when 'to' field is missing", async () => {
    authSession();
    const res = await POST(postRequest({}), { params });
    expect(res.status).toBe(400);
  });

  it("returns 400 when 'to' is not a valid email", async () => {
    authSession();
    const res = await POST(postRequest({ to: "not-an-email" }), { params });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/invalid email/i);
  });

  it("accepts an address an account can be registered with", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue(null);
    const res = await POST(postRequest({ to: "o&m@example.com" }), { params });
    expect(res.status).toBe(404);
  });

  it("returns 404 when match is not found", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue(null);
    vi.mocked(db.user.findUnique).mockResolvedValue(null);
    const res = await POST(postRequest({ to: "coach@example.com" }), { params });
    expect(res.status).toBe(404);
  });

  it("returns 404 when user is not found", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue(matchData as any);
    vi.mocked(db.user.findUnique).mockResolvedValue(null);
    const res = await POST(postRequest({ to: "coach@example.com" }), { params });
    expect(res.status).toBe(404);
  });

  it("sends the email and returns ok on success", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue(matchData as any);
    vi.mocked(db.user.findUnique).mockResolvedValue(userData as any);

    const res = await POST(postRequest({ to: "coach@example.com" }), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(mockSendMatchReportEmail).toHaveBeenCalledOnce();
    expect(mockSendMatchReportEmail).toHaveBeenCalledWith(
      "coach@example.com",
      matchData,
      userData
    );
  });

  it("scopes match lookup to the authenticated user", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue(matchData as any);
    vi.mocked(db.user.findUnique).mockResolvedValue(userData as any);

    await POST(postRequest({ to: "coach@example.com" }), { params });
    expect(db.match.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: MATCH_ID,
          userId: SESSION_USER_ID,
        }),
      })
    );
  });

  it("returns 500 when sendMatchReportEmail throws", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue(matchData as any);
    vi.mocked(db.user.findUnique).mockResolvedValue(userData as any);
    mockSendMatchReportEmail.mockRejectedValueOnce(new Error("SMTP failure"));

    const res = await POST(postRequest({ to: "coach@example.com" }), { params });
    expect(res.status).toBe(500);
  });
});
