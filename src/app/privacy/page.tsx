import Link from "next/link";
import { ArrowLeft, Vote } from "lucide-react";

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href="/"><ArrowLeft size={15} /> Back home</Link>
      </header>
      <article className="page-wrap max-w-3xl py-10">
        <div className="content-card">
          <p className="section-kicker">PRIVACY & SECURITY</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Designed to separate identity from choice.</h1>
          <div className="mt-7 space-y-5 text-sm leading-7 text-slate-600">
            <p>Campus Ballot stores a voter&apos;s eligibility and voted status separately from candidate vote counters. It does not create an individual ballot record or a receipt proving a choice.</p>
            <p>Voting is performed by one atomic database operation. Admins can see aggregate turnout, not a list of who has voted. Totals remain hidden until results are published.</p>
            <p><strong className="text-slate-900">Anonymity has limits.</strong> The database owner and infrastructure operators can access database state. Database transaction metadata, provider logs, network timing, WAL, and backups may allow correlation or weaken anonymity. A maintenance freeze can reduce transaction-ID information in live tuples; it cannot erase logs or backups or guarantee unlinkability.</p>
            <p>Anonymous complaints contain no user ID or submission timestamp in the complaint record. Network/security infrastructure may still process request metadata. Do not include names or identifying details in complaint text.</p>
          </div>
          <Link className="quiet-link mt-7" href="/">Return home</Link>
        </div>
      </article>
    </main>
  );
}
