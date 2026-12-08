"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, LockKeyhole, Vote } from "lucide-react";
import { complaintSchema } from "@/lib/schemas";
import { z } from "zod";

type Values = z.infer<typeof complaintSchema>;

export default function ComplaintPage({ params }: { params: Promise<{ id: string }> }) {
  const [electionId, setElectionId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(complaintSchema),
    defaultValues: { message: "" },
  });

  useEffect(() => {
    void params.then(({ id }) => setElectionId(id));
  }, [params]);

  async function submit(values: Values) {
    if (!electionId) return;
    setError(null);
    setSubmitted(false);
    let response: Response;
    try {
      response = await fetch("/api/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ electionId, message: values.message }),
      });
    } catch {
      setError("Connection failed. Please try again.");
      return;
    }
    const result = await response.json() as { error?: string; success?: boolean };
    if (!response.ok || !result.success) {
      setError(result.error ?? "Could not submit this complaint.");
      return;
    }
    reset();
    setSubmitted(true);
  }

  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href={electionId ? `/e/${electionId}` : "/dashboard"}><ArrowLeft size={15} /> Back to election</Link>
      </header>
      <section className="page-wrap grid min-h-[calc(100vh-80px)] place-items-center py-10">
        <form className="auth-card" onSubmit={handleSubmit(submit)}>
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><LockKeyhole size={20} /></div>
          <p className="section-kicker mt-5">PRIVATE REPORTING</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight">Report coercion.</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">Share what happened without signing in. Please do not include names or identifying details.</p>
          {submitted && <div className="success-panel mt-5" role="status">Your complaint was submitted. It contains no account ID or submission timestamp.</div>}
          {error && <div className="alert mt-5" role="alert">{error}</div>}
          <div className="field mt-6">
            <label htmlFor="complaint-message">What happened?</label>
            <textarea className="textarea" id="complaint-message" maxLength={2000} placeholder="Describe the incident without identifying details…" {...register("message")} />
            {errors.message && <span className="error-text">{errors.message.message}</span>}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">No sign-in required</span>
            <button className="button button-primary" disabled={isSubmitting || !electionId} type="submit">{isSubmitting ? "Sending…" : "Submit anonymously"}</button>
          </div>
          <p className="mt-5 text-[11px] leading-5 text-slate-500">Rate limiting uses a short-lived hashed network identifier in a separate security table. Network provider logs may also contain request metadata.</p>
        </form>
      </section>
    </main>
  );
}
