import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { z } from "zod";
import { parseBody, requiredString } from "@/lib/parseBody";
import { issueVerificationCode, RESEND_COOLDOWN_MS } from "@/lib/verification";

const schema = z.object({ email: requiredString("Email required") });

export async function POST(req: NextRequest) {
  const { data, response } = await parseBody(req, schema);
  if (response) return response;
  const { email } = data;

  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });

  // Return success even if user not found to avoid email enumeration
  if (!user || user.emailVerified) {
    return NextResponse.json({ ok: true });
  }

  if (user.emailVerificationSentAt) {
    const elapsed = Date.now() - user.emailVerificationSentAt.getTime();
    if (elapsed < RESEND_COOLDOWN_MS) {
      const secondsLeft = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      return NextResponse.json(
        { error: `Please wait ${secondsLeft} seconds before requesting another code.` },
        { status: 429 }
      );
    }
  }

  // False here means a concurrent request issued a code first.
  if (!(await issueVerificationCode(user.id, user.email))) {
    return NextResponse.json(
      { error: `Please wait ${RESEND_COOLDOWN_MS / 1000} seconds before requesting another code.` },
      { status: 429 }
    );
  }

  return NextResponse.json({ ok: true });
}
