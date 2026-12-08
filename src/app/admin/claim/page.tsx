"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Vote } from "lucide-react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

const schema = z.object({
  adminId: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/, "Use 3–32 letters, numbers, dashes or underscores."),
});
type Values = z.infer<typeof schema>;

export default function ClaimAdminPage() {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { adminId: "" },
  });

  async function submit(values: Values) {
    setMessage(null);
    setSuccess(false);
    const { error } = await createClient().rpc("claim_admin_id", { p_admin_id: values.adminId });
    if (error) {
      setMessage(error.message.includes("authorized") ? "This email address is not on the admin allowlist." : error.message);
      return;
    }
    setSuccess(true);
    setMessage("Admin ID created. Your dashboard is ready.");
    window.setTimeout(() => router.push("/dashboard"), 900);
  }

  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href="/dashboard"><ArrowLeft size={15} /> Dashboard</Link>
      </header>
      <section className="page-wrap grid min-h-[calc(100vh-80px)] place-items-center py-10">
        <form className="auth-card" onSubmit={handleSubmit(submit)}>
          <p className="section-kicker">ADMIN ACCESS</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Create your Admin ID</h1>
          <p className="mt-2 text-sm leading-7 text-slate-500">Use an authorized email address, then choose a unique ID for your election workspace.</p>
          <div className="field mt-6">
            <label htmlFor="admin-id">Admin ID</label>
            <input autoComplete="username" className="input" id="admin-id" maxLength={32} placeholder="e.g. campus-admin-01" {...register("adminId")} />
            {errors.adminId && <span className="error-text">{errors.adminId.message}</span>}
          </div>
          {message && <p className={success ? "success-panel mt-4" : "error-text mt-4"} role={success ? "status" : "alert"}>{message}</p>}
          <button className="button button-primary mt-6 w-full" disabled={isSubmitting || success} type="submit">
            {isSubmitting ? "Creating…" : "Create Admin ID"}
          </button>
          <p className="mt-4 text-xs leading-5 text-slate-500">Admin access is enabled by the system operator. This step cannot grant access to an unapproved account.</p>
        </form>
      </section>
    </main>
  );
}
