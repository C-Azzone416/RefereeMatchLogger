import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { issueVerificationCode } from "@/lib/verification";

export async function POST(req: NextRequest) {
  const { name, email, password, badgeNumber, currentGrade, state } = await req.json();

  if (!name || !email || !password) {
    return NextResponse.json({ error: "Name, email, and password required" }, { status: 400 });
  }

  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
  }

  const existing = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (existing) {
    if (existing.emailVerified) {
      return NextResponse.json({ error: "An account with this email already exists" }, { status: 409 });
    }

    // Unverified account — treat as a resend. Do NOT update the password;
    // allowing callers to overwrite the password here would let anyone
    // hijack an unverified account by registering with the same email.
    // Within the cooldown nothing is sent and the earlier code stays valid.
    await issueVerificationCode(existing.id, existing.email);

    return NextResponse.json({ ok: true, emailVerified: false });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await db.user.create({
    data: {
      name,
      email: email.toLowerCase(),
      passwordHash,
      badgeNumber: badgeNumber || null,
      currentGrade: currentGrade || "Grassroots",
      state: state || null,
      emailVerified: false,
    },
  });

  await issueVerificationCode(user.id, user.email);

  return NextResponse.json({ ok: true, emailVerified: false });
}
