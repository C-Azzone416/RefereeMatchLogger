import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// --- Mocks ---

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  getSession: mockGetSession,
}));

vi.mock("@/lib/db", () => {
  const db = {
    $transaction: vi.fn(async (run: (tx: unknown) => unknown) => run(db)),
    match: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    gameEvent: {
      create: vi.fn(),
      findFirst: vi.fn(),
      delete: vi.fn(),
    },
    supplementalReport: {
      create: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
  };
  return { db };
});

// Stub out Prisma.DbNull
vi.mock("@prisma/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prisma/client")>();
  return { ...actual, Prisma: { ...actual.Prisma, DbNull: null } };
});

import { POST, DELETE } from "@/app/api/matches/[id]/events/route";
import { db } from "@/lib/db";

// --- Helpers ---

const MATCH_ID = "match-abc";
const SESSION_USER_ID = "user-1";
const params = Promise.resolve({ id: MATCH_ID });

function authSession() {
  mockGetSession.mockResolvedValue({ userId: SESSION_USER_ID });
}

function unauthSession() {
  mockGetSession.mockResolvedValue({ userId: undefined });
}

function postRequest(body: object) {
  return new NextRequest(`http://localhost/api/matches/${MATCH_ID}/events`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

function deleteRequest(body: object) {
  return new NextRequest(`http://localhost/api/matches/${MATCH_ID}/events`, {
    method: "DELETE",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

const validEvent = {
  eventType: "goal",
  period: "1",
  minute: 23,
  team: "home",
  playerName: "Alice",
  playerNumber: "9",
  detail: { ownGoal: false },
};

const createdEvent = {
  id: "event-1",
  matchId: MATCH_ID,
  ...validEvent,
  stoppageTime: null,
  createdAt: new Date(),
};

// --- POST tests ---

describe("POST /api/matches/[id]/events", () => {
  beforeEach(() => {
    vi.mocked(db.match.findFirst).mockReset();
    vi.mocked(db.gameEvent.create).mockReset();
    vi.mocked(db.supplementalReport.create).mockReset();
  });

  it("returns 401 when not authenticated", async () => {
    unauthSession();
    const res = await POST(postRequest(validEvent), { params });
    expect(res.status).toBe(401);
  });

  it("returns 404 when match does not belong to user", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue(null);
    const res = await POST(postRequest(validEvent), { params });
    expect(res.status).toBe(404);
  });

  it("returns 400 when required event fields are missing", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    const { eventType, ...incomplete } = validEvent;
    const res = await POST(postRequest(incomplete), { params });
    expect(res.status).toBe(400);
  });

  it("returns 400 when team is missing", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    const { team, ...incomplete } = validEvent;
    const res = await POST(postRequest(incomplete), { params });
    expect(res.status).toBe(400);
  });

  it("creates and returns the event on success", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    vi.mocked(db.gameEvent.create).mockResolvedValue(createdEvent as any);

    const res = await POST(postRequest(validEvent), { params });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("event-1");
  });

  it("does NOT auto-create a supplemental report for non-red-card events", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    vi.mocked(db.gameEvent.create).mockResolvedValue(createdEvent as any);

    await POST(postRequest(validEvent), { params });
    expect(db.supplementalReport.create).not.toHaveBeenCalled();
  });

  it("auto-creates a draft supplemental report for red card events", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    const redCardEvent = { ...createdEvent, id: "ev-rc", eventType: "red_card" };
    vi.mocked(db.gameEvent.create).mockResolvedValue(redCardEvent as any);
    vi.mocked(db.supplementalReport.create).mockResolvedValue({ id: "supp-1" } as any);

    const redCardBody = {
      ...validEvent,
      eventType: "red_card",
      detail: { reason: "Violent conduct" },
    };
    const res = await POST(postRequest(redCardBody), { params });
    expect(res.status).toBe(201);
    expect(db.supplementalReport.create).toHaveBeenCalledOnce();

    const suppCall = vi.mocked(db.supplementalReport.create).mock.calls[0][0];
    expect(suppCall.data.incidentType).toBe("send_off");
    expect(suppCall.data.status).toBe("draft");
    expect(suppCall.data.gameEventId).toBe("ev-rc");
  });

  it("includes supplemental in the response for red card events", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    const redCardEvent = { ...createdEvent, id: "ev-rc", eventType: "red_card" };
    vi.mocked(db.gameEvent.create).mockResolvedValue(redCardEvent as any);
    vi.mocked(db.supplementalReport.create).mockResolvedValue({ id: "supp-1" } as any);

    const res = await POST(postRequest({ ...validEvent, eventType: "red_card" }), { params });
    const body = await res.json();
    expect(body.supplemental).toEqual({ id: "supp-1" });
  });

  it("fills both cautions into a second-caution draft", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    const cautions = {
      firstCautionMinute: 10,
      firstCautionPeriod: "1",
      firstCautionReason: "Dissent",
      secondCautionReason: "Delaying restart",
    };
    const detail = { reason: "Second caution", ...cautions };
    vi.mocked(db.gameEvent.create).mockResolvedValue({ ...createdEvent, eventType: "red_card", detail } as any);
    vi.mocked(db.supplementalReport.create).mockResolvedValue({ id: "supp-1" } as any);

    await POST(postRequest({ ...validEvent, eventType: "red_card", detail }), { params });

    expect(vi.mocked(db.supplementalReport.create).mock.calls[0][0].data.details).toEqual(cautions);
  });

  it("returns supplemental: null for non-red-card events", async () => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    vi.mocked(db.gameEvent.create).mockResolvedValue(createdEvent as any);

    const res = await POST(postRequest(validEvent), { params });
    const body = await res.json();
    expect(body.supplemental).toBeNull();
  });
});

// --- DELETE tests ---

describe("DELETE /api/matches/[id]/events", () => {
  beforeEach(() => {
    vi.mocked(db.gameEvent.findFirst).mockReset();
    vi.mocked(db.gameEvent.delete).mockReset();
  });

  it("returns 401 when not authenticated", async () => {
    unauthSession();
    const res = await DELETE(deleteRequest({ eventId: "ev-1" }), { params });
    expect(res.status).toBe(401);
  });

  it("returns 404 when event is not found or does not belong to user", async () => {
    authSession();
    vi.mocked(db.gameEvent.findFirst).mockResolvedValue(null);
    const res = await DELETE(deleteRequest({ eventId: "ev-1" }), { params });
    expect(res.status).toBe(404);
  });

  it("deletes the event and returns ok", async () => {
    authSession();
    vi.mocked(db.gameEvent.findFirst).mockResolvedValue({ id: "ev-1" } as any);
    vi.mocked(db.gameEvent.delete).mockResolvedValue({ id: "ev-1" } as any);

    const res = await DELETE(deleteRequest({ eventId: "ev-1" }), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(db.gameEvent.delete).toHaveBeenCalledWith({ where: { id: "ev-1" } });
  });

  const storedEvent = {
    id: "ev-1",
    matchId: MATCH_ID,
    team: "home",
    period: "1",
    minute: 23,
    stoppageTime: null,
    playerName: "Alice",
    playerNumber: "9",
  };

  async function deleteStoredEvent(eventType: string, detail: object | null) {
    authSession();
    vi.mocked(db.match.updateMany).mockClear();
    vi.mocked(db.supplementalReport.delete).mockClear();
    vi.mocked(db.gameEvent.findFirst).mockResolvedValue({ ...storedEvent, eventType, detail } as any);
    const res = await DELETE(deleteRequest({ eventId: "ev-1" }), { params });
    expect(res.status).toBe(200);
  }

  it("rejects a request without an eventId", async () => {
    authSession();
    const res = await DELETE(deleteRequest({}), { params });
    expect(res.status).toBe(400);
    expect(db.gameEvent.delete).not.toHaveBeenCalled();
  });

  it.each([
    [{ ownGoal: false }, "homeScore"],
    [{ ownGoal: true }, "awayScore"],
  ])("takes a deleted goal %o off %s", async (detail, field) => {
    await deleteStoredEvent("goal", detail);
    expect(db.match.updateMany).toHaveBeenCalledWith({
      where: { id: MATCH_ID, [field]: { gt: 0 } },
      data: { [field]: { decrement: 1 } },
    });
  });

  const autoDraft = {
    id: "rep-1",
    status: "draft",
    incidentType: "send_off",
    team: "home",
    playerName: "Alice",
    playerNumber: "9",
    minute: 23,
    stoppageTime: null,
    period: "1",
    offenseCode: "Violent conduct",
    details: { detailType: "violent" },
    officialName: null,
    officialRole: null,
    fieldLocation: null,
    narrative: null,
    submittedTo: null,
  };

  it("deletes an untouched draft report along with its event", async () => {
    vi.mocked(db.supplementalReport.findUnique).mockResolvedValue(autoDraft as any);
    await deleteStoredEvent("red_card", { reason: "Violent conduct" });
    expect(db.supplementalReport.delete).toHaveBeenCalledWith({ where: { id: "rep-1" } });
  });

  it("deletes an untouched second-caution draft", async () => {
    vi.mocked(db.supplementalReport.findUnique).mockResolvedValue({
      ...autoDraft,
      offenseCode: "Second caution",
      // Key order as Postgres would return it, not as it was written
      details: { secondCautionReason: "Dissent", firstCautionMinute: 10 },
    } as any);
    await deleteStoredEvent("red_card", {
      reason: "Second caution",
      firstCautionMinute: 10,
      secondCautionReason: "Dissent",
    });
    expect(db.supplementalReport.delete).toHaveBeenCalled();
  });

  it("deletes an untouched second-caution draft written before cautions were carried over", async () => {
    vi.mocked(db.supplementalReport.findUnique).mockResolvedValue({
      ...autoDraft,
      offenseCode: "Second caution",
      details: { secondCautionReason: "Second caution" },
    } as any);
    await deleteStoredEvent("red_card", { reason: "Second caution" });
    expect(db.supplementalReport.delete).toHaveBeenCalled();
  });

  it.each([
    { narrative: "What happened" },
    { playerNumber: "10" },
    { details: { detailType: "violent", bodyPartUsed: "elbow" } },
    { status: "complete" },
    { officialName: "Coach Smith" },
    { officialRole: "Head Coach" },
    { fieldLocation: "Center circle" },
    { submittedTo: "WYS" },
  ])("keeps a report the referee changed: %o", async (change) => {
    vi.mocked(db.supplementalReport.findUnique).mockResolvedValue({ ...autoDraft, ...change } as any);
    await deleteStoredEvent("red_card", { reason: "Violent conduct" });
    expect(db.supplementalReport.delete).not.toHaveBeenCalled();
  });
});

describe("unreadable request bodies", () => {
  it.each([["POST", POST], ["DELETE", DELETE]])("answers %s with a 400", async (method, handler) => {
    authSession();
    vi.mocked(db.match.findFirst).mockResolvedValue({ id: MATCH_ID } as any);
    const req = new NextRequest(`http://localhost/api/matches/${MATCH_ID}/events`, { method, body: "{not json" });
    const res = await handler(req, { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid request body");
  });
});
