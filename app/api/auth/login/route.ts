import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { z } from "zod";
import { parseBody, requiredString } from "@/lib/parseBody";
import { getSession } from "@/lib/session";

const required = requiredString("Email and password required");
const schema = z.object({ email: required, password: required });

export async function POST(req: NextRequest) {
  const { data, response } = await parseBody(req, schema);
  if (response) return response;
  const { email, password } = data;

  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) {
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  if (!user.emailVerified) {
    return NextResponse.json(
      { error: "Please verify your email before logging in. Check your inbox (and junk folder) for the verification code.", emailVerified: false },
      { status: 403 }
    );
  }

  const session = await getSession();
  session.userId = user.id;
  session.userName = user.name;
  await session.save();

  return NextResponse.json({ ok: true });
}
