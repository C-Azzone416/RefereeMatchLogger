import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { z } from "zod";
import { emailAddress, parseBody, requiredString } from "@/lib/parseBody";

export async function GET() {
  const session = await getSession();
  if (!session.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await db.user.findUnique({ where: { id: session.userId } });
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({
    id: user.id,
    name: user.name,
    email: user.email,
    badgeNumber: user.badgeNumber,
    grade: user.currentGrade,
    state: user.state,
  });
}

const required = requiredString("Name and email are required");
const schema = z.object({
  name: required,
  email: required,
  badgeNumber: z.string().nullish(),
  currentGrade: z.string().nullish(),
  state: z.string().nullish(),
  currentPassword: z.string().nullish(),
  newPassword: z.string().nullish(),
});

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, response } = await parseBody(req, schema);
  if (response) return response;
  const { name, email, badgeNumber, currentGrade, state, currentPassword, newPassword } = data;

  const user = await db.user.findUnique({ where: { id: session.userId } });
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // Check if email is taken by another user
  if (email.toLowerCase() !== user.email) {
    if (!emailAddress.safeParse(email).success) {
      return NextResponse.json({ error: "Invalid email address" }, { status: 400 });
    }

    const existing = await db.user.findUnique({ where: { email: email.toLowerCase() } });
    if (existing) {
      return NextResponse.json({ error: "That email is already in use" }, { status: 409 });
    }
  }

  // Handle password change
  let passwordHash = user.passwordHash;
  if (newPassword) {
    if (!currentPassword) {
      return NextResponse.json({ error: "Current password is required to set a new one" }, { status: 400 });
    }
    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
    }
    if (newPassword.length < 8) {
      return NextResponse.json({ error: "New password must be at least 8 characters" }, { status: 400 });
    }
    passwordHash = await bcrypt.hash(newPassword, 12);
  }

  const updated = await db.user.update({
    where: { id: session.userId },
    data: {
      name,
      email: email.toLowerCase(),
      badgeNumber: badgeNumber || null,
      currentGrade: currentGrade || null,
      state: state || null,
      passwordHash,
    },
  });

  // Update session name if it changed
  if (updated.name !== session.userName) {
    session.userName = updated.name;
    await session.save();
  }

  return NextResponse.json({ ok: true });
}
