import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { db } from "@/lib/db";
import { z } from "zod";
import { parseBody, requiredString } from "@/lib/parseBody";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

const required = requiredString("Token and new password required");
const schema = z.object({
  token: required,
  password: required.min(8, "Password must be at least 8 characters"),
});

export async function POST(req: NextRequest) {
  const { data, response } = await parseBody(req, schema);
  if (response) return response;
  const { token, password } = data;

  const hashedToken = hashToken(token);

  const user = await db.user.findFirst({
    where: {
      passwordResetToken: hashedToken,
      passwordResetExpiry: { gt: new Date() },
    },
  });

  if (!user) {
    return NextResponse.json({ error: "Invalid or expired reset link" }, { status: 400 });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash,
      passwordResetToken: null,
      passwordResetExpiry: null,
    },
  });

  return NextResponse.json({ ok: true });
}
