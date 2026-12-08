"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Vote } from "lucide-react";
import { electionFormSchema } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/client";
import { z } from "zod";
import { useRouter } from "next/navigation";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous";

type Values = z.input<typeof electionFormSchema>;

export default function NewElectionPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(electionFormSchema),
    defaultValues: { title: "", startsAt: "", endsAt: "" },
  });

  async function submit(values: Values) {
    setError(null);
    let supabase;
    try {
      supabase = createClient();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Supabase is not configured.");
      return;
    }
    try {
      await ensureAnonymousSession();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Temporary sessions are unavailable.");
      return;
    }

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) {
      setError(userError.message);
      return;
    }
    if (!user) {
      setError("Could not create a temporary session.");
      return;
    }
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profileError) {
      setError(profileError.message);
      return;
    }
    if (profile?.role !== "admin") {
      const adminId = `admin-${crypto.randomUUID().slice(0, 8)}`;
      const { error: claimError } = await supabase.rpc("claim_admin_id", { p_admin_id: adminId });
      if (claimError) {
        setError(claimError.message);
        return;
      }
    }
    const { data, error: createError } = await supabase.rpc("admin_create_election", {
      p_title: values.title.trim(),
      p_starts_at: new Date(values.startsAt).toISOString(),
      p_ends_at: new Date(values.endsAt).toISOString(),
    });
    if (createError) {
      setError(createError.code === "42501" || createError.message.includes("permission denied for function admin_create_election")
        ? "Temporary administrator access is required to create an election."
        : createError.message);
      return;
    }
    if (!data) {
      setError("The election was not created. Please retry.");
      return;
    }
    router.push(`/admin/elections/${data}`);
  }

  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href="/dashboard"><ArrowLeft size={15} /> Dashboard</Link>
      </header>
      <section className="page-wrap py-12">
        <div className="mx-auto max-w-2xl">
          <p className="section-kicker">NEW ELECTION</p>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight">Set the moment.</h1>
          <p className="mt-2 text-sm text-slate-500">Choose a clear title and the exact opening and closing times.</p>
          <form className="content-card mt-8 grid gap-5" onSubmit={handleSubmit(submit)}>
            <div className="field">
              <label htmlFor="title">Election title</label>
              <input className="input" id="title" maxLength={120} placeholder="Student Council Election 2026" {...register("title")} />
              {errors.title && <span className="error-text">{errors.title.message}</span>}
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="field">
                <label htmlFor="startsAt">Voting opens</label>
                <input className="input" id="startsAt" type="datetime-local" {...register("startsAt")} />
                {errors.startsAt && <span className="error-text">{errors.startsAt.message}</span>}
              </div>
              <div className="field">
                <label htmlFor="endsAt">Voting closes</label>
                <input className="input" id="endsAt" type="datetime-local" {...register("endsAt")} />
                {errors.endsAt && <span className="error-text">{errors.endsAt.message}</span>}
              </div>
            </div>
            {error && <div className="alert" role="alert">{error}</div>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
              <span className="text-xs text-slate-500">Times are checked against the database clock.</span>
              <button className="button button-primary" disabled={isSubmitting} type="submit">{isSubmitting ? "Creating…" : "Create election"}</button>
            </div>
          </form>
        </div>
      </section>
    </main>
  );
}
