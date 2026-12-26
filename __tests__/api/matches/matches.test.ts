import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// --- Mocks ---

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  getSession: mockGetSession,
}));

vi.mock("@/lib/db", () => ({
  db: {
    match: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
  },
}));

import { GET, POST } from "@/app/api/matches/route";
import { db } from "@/lib/db";

// --- Helpers ---

const SESSION_USER_ID = "user-1";

function authSession() {
  mockGetSession.mockResolvedValue({ userId: SESSION_USER_ID });
}

function unauthSession() {
  mockGetSession.mockResolvedValue({ userId: undefined });
}

function postRequest(body: object) {
  return new NextRequest("http://localhost/api/matches", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

function getRequest(params?: Record<string, string>) {
  const url = new URL("http://localhost/api/matches");
  if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  return new NextRequest(url.toString(), { method: "GET" });
}

const validMatchBody = {
  date: "2025-06-01",
  time: "10:00",
  venue: "City Park",
  field: "Field 2",
  competitionName: "Spring League",
  ageGroup: "U14",
  gender: "Boys",
  competitionLevel: "Competitive",
  homeTeam: "Red FC",
  awayTeam: "Blue United",
  role: "Center",
};

// --- Tests ---

describe("POST /api/matches", () => {
  beforeEach(() => {
    vi.mocked(db.match.create).mockReset();
  });

  it("returns 401 when not authenticated", async () => {
    unauthSession();
    const res = await POST(postRequest(validMatchBody));
    expect(res.status).toBe(401);
  });

  it("returns 400 when required fields are missing", async () => {
    authSession();
    const { homeTeam, ...incomplete } = validMatchBody;
    const res = await POST(postRequest(incomplete));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/missing required/i);
  });

  it("returns 400 when venue is missing", async () => {
    authSession();
    const { venue, ...incomplete } = validMatchBody;
    const res = await POST(postRequest(incomplete));
    expect(res.status).toBe(400);
  });

  it("returns 400 when role is missing", async () => {
    authSession();
    const { role, ...incomplete } = validMatchBody;
    const res = await POST(postRequest(incomplete));
    expect(res.status).toBe(400);
  });

  it("creates a match and returns the id on success", async () => {
    authSession();
    vi.mocked(db.match.create).mockResolvedValue({ id: "new-match-id" } as any);
    const res = await POST(postRequest(validMatchBody));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("new-match-id");
  });

  it("passes userId from session into create", async () => {
    authSession();
    vi.mocked(db.match.create).mockResolvedValue({ id: "m-1" } as any);
    await POST(postRequest(validMatchBody));
    const createArg = vi.mocked(db.match.create).mock.calls[0][0];
    expect(createArg.data.userId).toBe(SESSION_USER_ID);
  });

  it("defaults halfLength to 45 when not provided", async () => {
    authSession();
    vi.mocked(db.match.create).mockResolvedValue({ id: "m-1" } as any);
    await POST(postRequest(validMatchBody));
    const createArg = vi.mocked(db.match.create).mock.calls[0][0];
    expect(createArg.data.halfLength).toBe(45);
  });

  it("uses provided halfLength", async () => {
    authSession();
    vi.mocked(db.match.create).mockResolvedValue({ id: "m-1" } as any);
    await POST(postRequest({ ...validMatchBody, halfLength: 30 }));
    const createArg = vi.mocked(db.match.create).mock.calls[0][0];
    expect(createArg.data.halfLength).toBe(30);
  });

  it("handles overtimePossible string 'true'", async () => {
    authSession();
    vi.mocked(db.match.create).mockResolvedValue({ id: "m-1" } as any);
    await POST(postRequest({ ...validMatchBody, overtimePossible: "true" }));
    const createArg = vi.mocked(db.match.create).mock.calls[0][0];
    expect(createArg.data.overtimePossible).toBe(true);
  });

  it("returns 500 when db throws", async () => {
    authSession();
    vi.mocked(db.match.create).mockRejectedValue(new Error("DB failure"));
    const res = await POST(postRequest(validMatchBody));
    expect(res.status).toBe(500);
  });
});

describe("GET /api/matches", () => {
  beforeEach(() => {
    vi.mocked(db.match.findMany).mockReset();
    vi.mocked(db.match.count).mockReset();
  });

  it("returns 401 when not authenticated", async () => {
    unauthSession();
    const res = await GET(getRequest());
    expect(res.status).toBe(401);
  });

  it("returns paginated matches with total, limit, offset", async () => {
    authSession();
    vi.mocked(db.match.count).mockResolvedValue(5);
    vi.mocked(db.match.findMany).mockResolvedValue([
      {
        id: "m-1",
        homeTeam: "Red FC",
        awayTeam: "Blue United",
        date: new Date(2026, 2, 7),
        events: [{ eventType: "goal" }, { eventType: "yellow_card" }],
        _count: { supplementalReports: 0 },
      } as any,
    ]);

    const res = await GET(getRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(5);
    expect(body.limit).toBe(20);
    expect(body.offset).toBe(0);
    expect(body.matches).toHaveLength(1);
  });

  it("summarizes event counts instead of returning raw events", async () => {
    authSession();
    vi.mocked(db.match.count).mockResolvedValue(1);
    vi.mocked(db.match.findMany).mockResolvedValue([
      {
        id: "m-1",
        homeTeam: "A",
        awayTeam: "B",
        date: new Date(2026, 2, 7),
        events: [
          { eventType: "goal" },
          { eventType: "goal" },
          { eventType: "yellow_card" },
          { eventType: "red_card" },
        ],
        _count: { supplementalReports: 2 },
      } as any,
    ]);

    const res = await GET(getRequest());
    const body = await res.json();
    const match = body.matches[0];
    expect(match.goalCount).toBe(2);
    expect(match.yellowCards).toBe(1);
    expect(match.redCards).toBe(1);
    expect(match.supplementalCount).toBe(2);
    // Raw events array should not be present
    expect(match.events).toBeUndefined();
  });

  it("respects limit and offset query params", async () => {
    authSession();
    vi.mocked(db.match.count).mockResolvedValue(50);
    vi.mocked(db.match.findMany).mockResolvedValue([]);

    const res = await GET(getRequest({ limit: "10", offset: "20" }));
    const body = await res.json();
    expect(body.limit).toBe(10);
    expect(body.offset).toBe(20);
    expect(vi.mocked(db.match.findMany).mock.calls[0][0]).toMatchObject({
      take: 10,
      skip: 20,
    });
  });

  it("caps limit at 100", async () => {
    authSession();
    vi.mocked(db.match.count).mockResolvedValue(0);
    vi.mocked(db.match.findMany).mockResolvedValue([]);

    await GET(getRequest({ limit: "999" }));
    expect(vi.mocked(db.match.findMany).mock.calls[0][0]).toMatchObject({ take: 100 });
  });

  it("scopes query to the authenticated user only", async () => {
    authSession();
    vi.mocked(db.match.count).mockResolvedValue(0);
    vi.mocked(db.match.findMany).mockResolvedValue([]);

    await GET(getRequest());
    const whereClause = vi.mocked(db.match.findMany).mock.calls[0][0]!.where;
    expect(whereClause!.userId).toBe(SESSION_USER_ID);
  });

  it("returns 500 when db throws", async () => {
    authSession();
    vi.mocked(db.match.count).mockRejectedValue(new Error("DB failure"));
    vi.mocked(db.match.findMany).mockRejectedValue(new Error("DB failure"));
    const res = await GET(getRequest());
    expect(res.status).toBe(500);
  });
});

describe("GET /api/matches date label", () => {
  it("labels each match with its kick-off date as stored", async () => {
    authSession();
    vi.mocked(db.match.count).mockResolvedValue(1);
    vi.mocked(db.match.findMany).mockResolvedValue([
      { date: new Date(2026, 2, 7, 23, 30), events: [], _count: { supplementalReports: 0 } },
    ] as any);

    const body = await (await GET(getRequest())).json();
    expect(body.matches[0].dateLabel).toBe("Mar 7, 2026");
  });
});
