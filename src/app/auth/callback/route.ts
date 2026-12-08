import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const authError = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const requestedPath = url.searchParams.get("next") ?? "/dashboard";
  let redirectTarget = new URL("/dashboard", url.origin);
  try {
    const requestedTarget = new URL(requestedPath, url.origin);
    if (requestedTarget.origin === url.origin) redirectTarget = requestedTarget;
  } catch {
    redirectTarget = new URL("/dashboard", url.origin);
  }
  if (authError || !code) {
    return NextResponse.redirect(new URL("/auth/sign-in?error=auth", url.origin));
  }
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL("/auth/sign-in?error=auth", url.origin));
  return NextResponse.redirect(redirectTarget);
}
