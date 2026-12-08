import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Vote } from "lucide-react";
import { EmailSignInForm } from "@/components/email-sign-in-form";

export default function SignInPage() {
  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href="/"><ArrowLeft size={15} /> Back home</Link>
      </header>
      <section className="page-wrap grid min-h-[calc(100vh-80px)] place-items-center py-10">
        <div className="auth-card">
          <div className="eyebrow"><span className="status-dot" /> PRIVATE STUDENT ELECTIONS</div>
          <h1 className="mt-6 text-3xl font-extrabold tracking-tight">Welcome to your ballot.</h1>
          <p className="mt-2 text-sm leading-7 text-slate-500">Enter your email and we’ll send you a secure sign-in link.</p>
          <Suspense fallback={<div className="empty-state mt-7">Loading sign-in…</div>}><EmailSignInForm /></Suspense>
          <p className="mt-5 text-center text-xs text-slate-500">Your choice is never linked to your identity.</p>
        </div>
      </section>
    </main>
  );
}
