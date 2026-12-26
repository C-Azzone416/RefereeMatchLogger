import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * Reads a JSON request body and checks it against a schema. On failure, returns
 * the 400 response to send: the first problem as `error`, all of them in `fields`.
 */
export async function parseBody<S extends z.ZodType>(
  req: NextRequest,
  schema: S
): Promise<{ data: z.output<S>; response?: never } | { data?: never; response: NextResponse }> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return { response: NextResponse.json({ error: "Invalid request body" }, { status: 400 }) };
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".");
      if (key && !fields[key]) fields[key] = issue.message;
    }
    const first = result.error.issues[0];
    return {
      response: NextResponse.json(
        { error: first.path.length ? first.message : "Invalid request body", fields },
        { status: 400 }
      ),
    };
  }

  return { data: result.data };
}

/** The browser's rule for type="email"; zod's default refuses some valid addresses. */
export const emailAddress = z.email({ pattern: z.regexes.html5Email, error: "Invalid email address" });

/** A string that must be present and non-empty. */
export const requiredString = (message: string) => z.string({ error: message }).min(1, message);

/** Any JSON object, for routes that check their own fields. */
export const jsonObject = z.record(z.string(), z.any());
