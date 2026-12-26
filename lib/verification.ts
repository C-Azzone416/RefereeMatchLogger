import crypto from "crypto";
import { db } from "@/lib/db";
import { sendVerificationEmail } from "@/lib/email";

export const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const CODE_LIFETIME_MS = 15 * 60 * 1000; // 15 minutes

export function hashCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

/**
 * Stores a new verification code, resetting the attempt count, and emails it.
 * Returns false without doing either if a code was issued within the cooldown.
 */
export async function issueVerificationCode(userId: string, email: string): Promise<boolean> {
  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = hashCode(code);

  // The cooldown is part of the update so that concurrent requests cannot all pass it.
  const { count } = await db.user.updateMany({
    where: {
      id: userId,
      OR: [
        { emailVerificationSentAt: null },
        { emailVerificationSentAt: { lte: new Date(Date.now() - RESEND_COOLDOWN_MS) } },
      ],
    },
    data: {
      emailVerificationCode: codeHash,
      emailVerificationExpiry: new Date(Date.now() + CODE_LIFETIME_MS),
      emailVerificationAttempts: 0,
      emailVerificationSentAt: new Date(),
    },
  });
  if (count === 0) return false;

  try {
    await sendVerificationEmail(email, code);
  } catch (err) {
    // Release the cooldown so a retry sends again, and drop the code that never
    // arrived so it cannot be guessed at in the meantime.
    await db.user.updateMany({
      where: { id: userId, emailVerificationCode: codeHash },
      data: {
        emailVerificationCode: null,
        emailVerificationExpiry: null,
        emailVerificationSentAt: null,
      },
    });
    throw err;
  }
  return true;
}
