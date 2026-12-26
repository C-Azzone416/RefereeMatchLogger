import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/session", () => ({
  getSession: vi.fn(async () => ({ userId: "user-1" })),
}));

vi.mock("@/lib/db", () => ({
  db: {
    match: {
      findFirst: vi.fn(async () => ({
        date: new Date(2026, 2, 7, 10, 0),
        role: "Center",
        homeTeam: "Home",
        awayTeam: "Away",
        events: [
          { eventType: "red_card", team: "home", minute: 30, detail: { reason: "Second caution" } },
          { eventType: "red_card", team: "away", minute: 40, detail: { reason: "Violent conduct" } },
        ],
      })),
    },
    user: { findUnique: vi.fn(async () => ({ name: "Ref" })) },
  },
}));

import { GET } from "@/app/api/matches/[id]/export/arbiter/route";

describe("GET /api/matches/[id]/export/arbiter", () => {
  it("labels only second-caution send-offs as such", async () => {
    const res = await GET(new NextRequest("http://localhost/"), { params: Promise.resolve({ id: "m-1" }) });
    const csv = await res.text();
    expect(csv).toContain("30' | Home | Second caution | Send Off (2nd Caution)");
    expect(csv).toContain("40' | Away | Violent conduct | Send Off,");
  });
});
