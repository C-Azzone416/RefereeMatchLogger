import { describe, it, expect, vi, beforeEach } from "vitest";

// Hoist the mock so it's available when nodemailer is imported at module scope
const { mockSendMail } = vi.hoisted(() => ({
  mockSendMail: vi.fn().mockResolvedValue({}),
}));

vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn().mockReturnValue({ sendMail: mockSendMail }),
  },
}));

// Also mock date-fns format to keep snapshots deterministic
vi.mock("date-fns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("date-fns")>();
  return {
    ...actual,
    format: vi.fn((date: Date, fmt: string) => {
      if (fmt === "MMMM d, yyyy") return "January 1, 2025";
      if (fmt === "h:mm a") return "3:00 PM";
      return actual.format(date, fmt);
    }),
  };
});

import { sendMatchReportEmail } from "@/lib/email";
import type { Match, GameEvent } from "@prisma/client";

const baseMatch: Match & { events: GameEvent[] } = {
  id: "match-1",
  userId: "user-1",
  date: new Date("2025-01-01T15:00:00"),
  venue: "City Park",
  field: "Field 1",
  competitionName: "Spring League",
  ageGroup: "U14",
  gender: "Boys",
  competitionLevel: "Competitive",
  homeTeam: "Red FC",
  awayTeam: "Blue United",
  homeJerseyColor: "Red",
  awayJerseyColor: "Blue",
  homeHeadCoach: "Coach A",
  awayHeadCoach: "Coach B",
  halfLength: 45,
  overtimePossible: false,
  homeScore: 2,
  awayScore: 1,
  halfTimeHomeScore: 1,
  halfTimeAwayScore: 0,
  extraTime: false,
  penalties: false,
  role: "Center",
  centerRefName: null,
  centerRefBadge: null,
  ar1Name: "AR One",
  ar1Badge: "AR-001",
  ar2Name: "AR Two",
  ar2Badge: null,
  narrative: null,
  matchAbandoned: false,
  abandonReason: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  events: [],
};

const baseUser = {
  name: "Jane Ref",
  badgeNumber: "12345",
  currentGrade: "Grade 8",
  state: "CA",
};

describe("sendMatchReportEmail", () => {
  beforeEach(() => {
    mockSendMail.mockClear();
  });

  it("sends an email with the correct subject line", async () => {
    await sendMatchReportEmail("test@example.com", baseMatch, baseUser);
    expect(mockSendMail).toHaveBeenCalledOnce();
    const call = mockSendMail.mock.calls[0][0];
    expect(call.to).toBe("test@example.com");
    expect(call.subject).toContain("Red FC vs Blue United");
  });

  it("includes both html and text parts", async () => {
    await sendMatchReportEmail("test@example.com", baseMatch, baseUser);
    const call = mockSendMail.mock.calls[0][0];
    expect(call.html).toBeTruthy();
    expect(call.text).toBeTruthy();
  });

  it("escapes XSS in team names in HTML output", async () => {
    const xssMatch = {
      ...baseMatch,
      homeTeam: '<script>alert("xss")</script>',
      awayTeam: "Blue",
    };
    await sendMatchReportEmail("test@example.com", xssMatch, baseUser);
    const { html } = mockSendMail.mock.calls[0][0];
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("escapes XSS in player names in HTML output", async () => {
    const xssEvent: GameEvent = {
      id: "ev-1",
      matchId: "match-1",
      eventType: "yellow_card",
      period: "1",
      minute: 30,
      stoppageTime: null,
      team: "home",
      playerName: '<img src=x onerror=alert(1)>',
      playerNumber: "7",
      detail: { reason: "Unsporting behavior" } as object,
      createdAt: new Date(),
    };
    const matchWithEvent = { ...baseMatch, events: [xssEvent] };
    await sendMatchReportEmail("test@example.com", matchWithEvent, baseUser);
    const { html } = mockSendMail.mock.calls[0][0];
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });

  it("escapes XSS in user name in HTML output", async () => {
    const xssUser = { ...baseUser, name: '<b onmouseover=alert(1)>Ref</b>' };
    await sendMatchReportEmail("test@example.com", baseMatch, xssUser);
    const { html } = mockSendMail.mock.calls[0][0];
    expect(html).not.toContain("<b onmouseover");
    expect(html).toContain("&lt;b");
  });

  it("escapes XSS in narrative in HTML output", async () => {
    const matchWithNarrative = {
      ...baseMatch,
      narrative: '<script>stealCookies()</script>Game was intense.',
    };
    await sendMatchReportEmail("test@example.com", matchWithNarrative, baseUser);
    const { html } = mockSendMail.mock.calls[0][0];
    expect(html).not.toContain("<script>stealCookies");
    expect(html).toContain("&lt;script&gt;");
  });

  it("renders stoppage time in minute label", async () => {
    const stoppageEvent: GameEvent = {
      id: "ev-2",
      matchId: "match-1",
      eventType: "goal",
      period: "1",
      minute: 45,
      stoppageTime: 3,
      team: "home",
      playerName: "Alice",
      playerNumber: "9",
      detail: {} as object,
      createdAt: new Date(),
    };
    const matchWithEvent = { ...baseMatch, events: [stoppageEvent] };
    await sendMatchReportEmail("test@example.com", matchWithEvent, baseUser);
    const { text } = mockSendMail.mock.calls[0][0];
    expect(text).toContain("45+3'");
  });

  it("renders match abandoned notice in HTML and text", async () => {
    const abandonedMatch = {
      ...baseMatch,
      matchAbandoned: true,
      abandonReason: "Weather",
    };
    await sendMatchReportEmail("test@example.com", abandonedMatch, baseUser);
    const { html, text } = mockSendMail.mock.calls[0][0];
    expect(html).toContain("Match Abandoned");
    expect(text).toContain("MATCH ABANDONED");
    expect(html).toContain("Weather");
    expect(text).toContain("Weather");
  });

  it("renders disciplinary summary for yellow and red cards", async () => {
    const yellowCard: GameEvent = {
      id: "ev-3",
      matchId: "match-1",
      eventType: "yellow_card",
      period: "2",
      minute: 60,
      stoppageTime: null,
      team: "away",
      playerName: "Bob",
      playerNumber: "4",
      detail: { reason: "Unsporting behavior" } as object,
      createdAt: new Date(),
    };
    const matchWithCards = { ...baseMatch, events: [yellowCard] };
    await sendMatchReportEmail("test@example.com", matchWithCards, baseUser);
    const { html } = mockSendMail.mock.calls[0][0];
    expect(html).toContain("Cautions (1)");
    expect(html).toContain("Bob");
  });

  it("includes AR officials in HTML when role is Center", async () => {
    await sendMatchReportEmail("test@example.com", baseMatch, baseUser);
    const { html } = mockSendMail.mock.calls[0][0];
    expect(html).toContain("AR One");
    expect(html).toContain("AR-001");
    expect(html).toContain("AR Two");
  });

  it("shows center ref name when role is AR", async () => {
    const arMatch = {
      ...baseMatch,
      role: "AR1",
      centerRefName: "John Center",
      centerRefBadge: "CR-99",
    };
    await sendMatchReportEmail("test@example.com", arMatch, baseUser);
    const { html, text } = mockSendMail.mock.calls[0][0];
    expect(html).toContain("John Center");
    expect(text).toContain("John Center");
  });
});
