"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Vote } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous";

export default function ClaimAdminPage() {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(true);

  useEffect(() => {
    void activateAdmin();
  }, []);

  async function activateAdmin() {
    setMessage(null);
    try {
      await ensureAnonymousSession();
      const adminId = `admin-${crypto.randomUUID().slice(0, 8)}`;
      const { error } = await createClient().rpc("claim_admin_id", { p_admin_id: adminId });
      setIsSubmitting(false);
      if (error) {
        setMessage(error.message.includes("already") ? "Your temporary admin ID is ready." : error.message);
        if (!error.message.includes("already")) return;
      } else {
        setMessage("Admin ID created. Your dashboard is ready.");
      }
      window.setTimeout(() => router.push("/dashboard"), 900);
    } catch (reason) {
      setIsSubmitting(false);
      setMessage(reason instanceof Error ? reason.message : "Could not create an admin session.");
    }
  }

  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href="/dashboard"><ArrowLeft size={15} /> Dashboard</Link>
      </header>
      <section className="page-wrap grid min-h-[calc(100vh-80px)] place-items-center py-10">
        <div className="auth-card">
          <p className="section-kicker">ADMIN ACCESS</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Create your Admin ID</h1>
          <p className="mt-2 text-sm leading-7 text-slate-500">Temporary demo mode creates an election administrator session automatically.</p>
          {message && <p className="success-panel mt-4" role="status">{message}</p>}
          {isSubmitting && <p className="mt-4 text-sm text-slate-500">Creating your temporary admin session…</p>}
        </div>
      </section>
    </main>
  );
}
