import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/admin";

const complaintRequestSchema = z.object({
  electionId: z.string().uuid(),
  message: z.string().trim().min(10).max(2000),
});

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = complaintRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid anonymous complaint." }, { status: 400 });
  }

  const forwardedAddresses = request.headers.get("x-forwarded-for")
    ?.split(",").map((address) => address.trim()).filter(Boolean);
  const ip = forwardedAddresses?.at(-1) ?? request.headers.get("x-real-ip");
  const secret = process.env.RATE_LIMIT_SECRET;
  if (!ip || !secret || secret.length < 32) {
    return NextResponse.json({ error: "Complaint submission is temporarily unavailable." }, { status: 503 });
  }

  try {
    const bucketKey = createHmac("sha256", secret)
      .update(`complaint:${parsed.data.electionId}:${ip}`)
      .digest("hex");
    const supabase = createServiceRoleClient();
    const { data: allowed, error: rateError } = await supabase.rpc("consume_rate_limit", {
      p_bucket_key: bucketKey,
      p_limit: 3,
      p_window_seconds: 60,
    });
    if (rateError) throw rateError;
    if (!allowed) {
      return NextResponse.json(
        { error: "Please wait a minute before sending another complaint." },
        { status: 429, headers: { "Retry-After": "60" } },
      );
    }

    const { error: submitError } = await supabase.rpc("submit_complaint", {
      p_election_id: parsed.data.electionId,
      p_message: parsed.data.message,
    });
    if (submitError) throw submitError;
    return NextResponse.json({ success: true }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "We could not submit this complaint. Please try again later." },
      { status: 503 },
    );
  }
}
