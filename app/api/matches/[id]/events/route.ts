import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { Prisma, type SupplementalReport } from "@prisma/client";
import { offenseCodeToDetailType } from "@/lib/supplementalTypes";

// Detail keys that POST fills in by itself when it creates a draft.
const AUTO_DETAIL_KEYS = ["detailType", "secondCautionReason"];

function isUntouchedDraft(report: SupplementalReport): boolean {
  return (
    report.status === "draft" &&
    !report.narrative &&
    !report.fieldLocation &&
    !report.submittedTo &&
    !report.officialName &&
    Object.keys(report.details ?? {}).every((key) => AUTO_DETAIL_KEYS.includes(key))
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

    const body = await req.json();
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
      const offenseCode = parsedDetail?.reason as string | undefined;
      const isSecondCaution = parsedDetail?.reason === "Second caution";

      supplemental = await db.supplementalReport.create({
        data: {
          matchId: id,
          gameEventId: event.id,
          incidentType: "send_off",
          team,
          playerName: playerName || null,
          playerNumber: playerNumber || null,
          minute: Number(minute),
          stoppageTime: stoppageTime ? Number(stoppageTime) : null,
          period,
          offenseCode: offenseCode || null,
          status: "draft",
          // Pre-populate second caution details if applicable
          details: isSecondCaution
            ? { secondCautionReason: offenseCode }
            : offenseCode
            ? { detailType: offenseCodeToDetailType(offenseCode) }
            : Prisma.DbNull,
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
    const { eventId } = await req.json();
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
      if (report && isUntouchedDraft(report)) {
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
