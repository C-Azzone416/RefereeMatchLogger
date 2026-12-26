import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { z } from "zod";
import { parseBody, requiredString } from "@/lib/parseBody";
import { getSession } from "@/lib/session";
import { hashCode } from "@/lib/verification";

const MAX_ATTEMPTS = 3;

const schema = z.object({
  email: requiredString("Email and code required"),
  code: z.union([requiredString("Email and code required"), z.number()], { error: "Email and code required" }),
});

export async function POST(req: NextRequest) {
  const { data, response } = await parseBody(req, schema);
  if (response) return response;
  const { email, code } = data;

  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });

  if (!user) {
    return NextResponse.json({ error: "Invalid code" }, { status: 400 });
  }

  if (user.emailVerified) {
    return NextResponse.json({ error: "Email already verified" }, { status: 400 });
  }

  if (!user.emailVerificationCode || !user.emailVerificationExpiry) {
    return NextResponse.json({ error: "No verification code found. Please request a new one." }, { status: 400 });
  }

  if (user.emailVerificationAttempts >= MAX_ATTEMPTS) {
    return NextResponse.json(
      { error: "Too many incorrect attempts. Please request a new code.", tooManyAttempts: true },
      { status: 400 }
    );
  }

  if (new Date() > user.emailVerificationExpiry) {
    return NextResponse.json(
      { error: "Verification code has expired. Please request a new one.", expired: true },
      { status: 400 }
    );
  }

  // Count the attempt before checking the code, so that concurrent requests
  // cannot get more than MAX_ATTEMPTS guesses between them.
  // The code must also still be the one read above, not a newer one.
  const { count } = await db.user.updateMany({
    where: {
      id: user.id,
      emailVerificationCode: user.emailVerificationCode,
      emailVerificationAttempts: { lt: MAX_ATTEMPTS },
    },
    data: { emailVerificationAttempts: { increment: 1 } },
  });
  if (count === 0) {
    const current = await db.user.findUnique({ where: { id: user.id } });
    if (current?.emailVerificationCode !== user.emailVerificationCode) {
      return NextResponse.json(
        { error: "That code has been replaced. Enter the newest code we sent." },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "Too many incorrect attempts. Please request a new code.", tooManyAttempts: true },
      { status: 400 }
    );
  }

  const codeHash = hashCode(String(code).trim());
  if (codeHash !== user.emailVerificationCode) {
    const attemptsLeft = MAX_ATTEMPTS - (user.emailVerificationAttempts + 1);
    return NextResponse.json(
      { error: `Incorrect code. ${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} remaining.` },
      { status: 400 }
    );
  }

  await db.user.update({
    where: { id: user.id },
    data: {
      emailVerified: true,
      emailVerificationCode: null,
      emailVerificationExpiry: null,
      emailVerificationAttempts: 0,
      emailVerificationSentAt: null,
    },
  });

  const session = await getSession();
  session.userId = user.id;
  session.userName = user.name;
  await session.save();

  return NextResponse.json({ ok: true });
}
