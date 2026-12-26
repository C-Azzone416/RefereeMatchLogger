import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { z } from "zod";
import { parseBody, requiredString } from "@/lib/parseBody";
import { issueVerificationCode } from "@/lib/verification";

const required = requiredString("Name, email, and password required");
const schema = z.object({
  name: required,
  email: required.pipe(z.email("Invalid email address")),
  password: required.min(8, "Password must be at least 8 characters"),
  badgeNumber: z.string().nullish(),
  currentGrade: z.string().nullish(),
  state: z.string().nullish(),
});

export async function POST(req: NextRequest) {
  const { data, response } = await parseBody(req, schema);
  if (response) return response;
  const { name, email, password, badgeNumber, currentGrade, state } = data;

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
