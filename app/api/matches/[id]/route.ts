import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { jsonObject, parseBody } from "@/lib/parseBody";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const match = await db.match.findFirst({
      where: { id, userId: session.userId },
      include: {
        events: { orderBy: { createdAt: "asc" } },
        players: true,
        supplementalReports: {
          select: { id: true, incidentType: true, status: true, offenseCode: true, playerName: true, playerNumber: true, minute: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!match) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const pendingSupplementals = match.supplementalReports.filter((r) => r.status === "draft").length;

    return NextResponse.json({ ...match, pendingSupplementals });
  } catch (err) {
    console.error("GET /api/matches/[id]:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const match = await db.match.findFirst({ where: { id, userId: session.userId } });
    if (!match) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const { data: body, response } = await parseBody(req, jsonObject);
    if (response) return response;

    const updated = await db.match.update({
      where: { id },
      data: {
        ...(body.homeScore          !== undefined && { homeScore: Number(body.homeScore) }),
        ...(body.awayScore          !== undefined && { awayScore: Number(body.awayScore) }),
        ...(body.halfTimeHomeScore  !== undefined && { halfTimeHomeScore: Number(body.halfTimeHomeScore) }),
        ...(body.halfTimeAwayScore  !== undefined && { halfTimeAwayScore: Number(body.halfTimeAwayScore) }),
        ...(body.homeHeadCoach      !== undefined && { homeHeadCoach: body.homeHeadCoach || null }),
        ...(body.awayHeadCoach      !== undefined && { awayHeadCoach: body.awayHeadCoach || null }),
        ...(body.halfLength          !== undefined && { halfLength: Number(body.halfLength) }),
        ...(body.overtimePossible   !== undefined && { overtimePossible: Boolean(body.overtimePossible) }),
        ...(body.narrative          !== undefined && { narrative: body.narrative }),
        ...(body.matchAbandoned     !== undefined && { matchAbandoned: body.matchAbandoned }),
        ...(body.abandonReason      !== undefined && { abandonReason: body.abandonReason }),
        ...(body.extraTime          !== undefined && { extraTime: body.extraTime }),
        ...(body.penalties          !== undefined && { penalties: body.penalties }),
        ...(body.centerRefName      !== undefined && { centerRefName: body.centerRefName || null }),
        ...(body.centerRefBadge     !== undefined && { centerRefBadge: body.centerRefBadge || null }),
        ...(body.ar1Name            !== undefined && { ar1Name: body.ar1Name || null }),
        ...(body.ar1Badge           !== undefined && { ar1Badge: body.ar1Badge || null }),
        ...(body.ar2Name            !== undefined && { ar2Name: body.ar2Name || null }),
        ...(body.ar2Badge           !== undefined && { ar2Badge: body.ar2Badge || null }),
      },
    });

    return NextResponse.json(updated);
  } catch (err) {
    console.error("PATCH /api/matches/[id]:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const match = await db.match.findFirst({ where: { id, userId: session.userId } });
    if (!match) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await db.match.delete({ where: { id } });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/matches/[id]:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
