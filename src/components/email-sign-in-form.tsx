"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { emailSignInSchema } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/client";
import { z } from "zod";

type Values = z.infer<typeof emailSignInSchema>;

export function EmailSignInForm() {
  const searchParams = useSearchParams();
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(emailSignInSchema),
    defaultValues: { email: "" },
  });

  async function submit(values: Values) {
    setError(null);
    setSentEmail(null);
    try {
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      callbackUrl.searchParams.set("next", searchParams.get("next") ?? "/dashboard");
      const { error: authError } = await createClient().auth.signInWithOtp({
        email: values.email,
        options: { emailRedirectTo: callbackUrl.toString() },
      });
      if (authError) throw authError;
      setSentEmail(values.email);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send a sign-in link.");
    }
  }

  return (
    <>
      {searchParams.has("error") && <div className="alert mt-5" role="alert">That sign-in link expired or could not be verified. Request a new link.</div>}
      {error && <div className="alert mt-5" role="alert">{error}</div>}
      {sentEmail ? (
        <div className="success-panel mt-7" role="status">
          <strong>Check your email</strong>
          <span className="mt-1 block">We sent a secure sign-in link to {sentEmail}.</span>
          <button className="button button-outline button-small mt-4" onClick={() => setSentEmail(null)} type="button">Use a different email</button>
        </div>
      ) : (
        <form className="mt-7" onSubmit={handleSubmit(submit)}>
          <div className="field">
            <label htmlFor="sign-in-email">Email address</label>
            <input autoComplete="email" className="input" id="sign-in-email" maxLength={254} type="email" {...register("email")} />
            {errors.email && <span className="error-text">{errors.email.message}</span>}
          </div>
          <button className="button button-primary mt-5 w-full" disabled={isSubmitting} type="submit">
            {isSubmitting ? "Sending link…" : "Email me a sign-in link"}
          </button>
        </form>
      )}
    </>
  );
}
