import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { jsonObject, parseBody } from "@/lib/parseBody";
import { Prisma, type GameEvent, type SupplementalReport } from "@prisma/client";
import { offenseCodeToDetailType } from "@/lib/supplementalTypes";
import { isDeepStrictEqual } from "util";

const CAUTION_KEYS = [
  "firstCautionMinute",
  "firstCautionPeriod",
  "firstCautionReason",
  "secondCautionReason",
];

// The draft that POST creates for a red card, built from the event alone.
function draftFromEvent(event: GameEvent) {
  const eventDetail = (event.detail ?? {}) as Record<string, string | number>;
  const reason = eventDetail.reason as string | undefined;
  const cautions = Object.fromEntries(
    CAUTION_KEYS.filter((key) => eventDetail[key]).map((key) => [key, eventDetail[key]])
  );

  return {
    incidentType: "send_off",
    team: event.team,
    playerName: event.playerName,
    playerNumber: event.playerNumber,
    minute: event.minute,
    stoppageTime: event.stoppageTime,
    period: event.period,
    offenseCode: reason || null,
    // Pre-populate second caution details if applicable
    details:
      reason === "Second caution" && Object.keys(cautions).length > 0
        ? cautions
        : reason
          ? { detailType: offenseCodeToDetailType(reason) }
          : null,
  };
}

// Red cards logged before the cautions were carried in the event got this draft.
function isLegacySecondCaution(report: SupplementalReport, event: GameEvent): boolean {
  return (
    isDeepStrictEqual(event.detail, { reason: "Second caution" }) &&
    isDeepStrictEqual(report.details, { secondCautionReason: "Second caution" })
  );
}

// True only if every value is still what POST wrote, so deleting loses nothing.
function isUntouchedDraft(report: SupplementalReport, event: GameEvent): boolean {
  const { details, ...columns } = draftFromEvent(event);

  return (
    report.status === "draft" &&
    Object.entries(columns).every(
      ([key, value]) => report[key as keyof typeof columns] === value
    ) &&
    // Postgres reorders JSON keys, so compare by value
    (isDeepStrictEqual(report.details, details) || isLegacySecondCaution(report, event)) &&
    !report.officialName &&
    !report.officialRole &&
    !report.fieldLocation &&
    !report.narrative &&
    !report.submittedTo
  );
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const match = await db.match.findFirst({
      where: { id, userId: session.userId },
    });

    if (!match) {
      return NextResponse.json({ error: "Match not found" }, { status: 404 });
    }

    const { data: body, response } = await parseBody(req, jsonObject);
    if (response) return response;
    const { eventType, period, minute, stoppageTime, team, playerName, playerNumber, detail } = body;

    if (!eventType || !period || minute === undefined || !team) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const parsedDetail = detail && typeof detail === "object" ? detail : null;

    const event = await db.gameEvent.create({
      data: {
        matchId: id,
        eventType,
        period,
        minute: Number(minute),
        stoppageTime: stoppageTime ? Number(stoppageTime) : null,
        team,
        playerName: playerName || null,
        playerNumber: playerNumber || null,
        detail: parsedDetail ?? null,
      },
    });

    // Auto-create a draft supplemental report for every red card
    let supplemental = null;
    if (eventType === "red_card") {
      const draft = draftFromEvent(event);

      supplemental = await db.supplementalReport.create({
        data: {
          ...draft,
          details: draft.details ?? Prisma.DbNull,
          matchId: id,
          gameEventId: event.id,
          status: "draft",
        },
      });
    }

    // Spread event fields at the top level so clients expecting a bare GameEvent
    // still work; supplemental is included as an extra field for clients that need it.
    return NextResponse.json({ ...event, supplemental }, { status: 201 });
  } catch (err) {
    console.error("POST /api/matches/[id]/events:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const { data: body, response } = await parseBody(req, jsonObject);
    if (response) return response;
    const { eventId } = body;
    // Prisma drops an undefined filter, which would match any event in the match.
    if (!eventId) {
      return NextResponse.json({ error: "Missing eventId" }, { status: 400 });
    }

    const event = await db.gameEvent.findFirst({
      where: { id: eventId, match: { userId: session.userId, id } },
    });

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // The stored score is kept alongside the events, so removing a goal has to
    // take it off the score too. An own goal counts for the other team.
    await db.$transaction(async (tx) => {
      // The schema only clears a report's link when its event is deleted
      // (onDelete: SetNull), so an auto-created draft would be left behind.
      // Keep any report the referee has written in.
      const report = await tx.supplementalReport.findUnique({
        where: { gameEventId: eventId },
      });
      if (report && isUntouchedDraft(report, event)) {
        await tx.supplementalReport.delete({ where: { id: report.id } });
      }

      await tx.gameEvent.delete({ where: { id: eventId } });

      if (event.eventType !== "goal") return;

      const ownGoal = (event.detail as { ownGoal?: boolean } | null)?.ownGoal;
      const scoredByHome = (event.team === "home") !== Boolean(ownGoal);
      const field = scoredByHome ? "homeScore" : "awayScore";

      await tx.match.updateMany({
        where: { id, [field]: { gt: 0 } },
        data: { [field]: { decrement: 1 } },
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/matches/[id]/events:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
