"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, CircleHelp, Plus, Vote } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useCurrentTime } from "@/lib/hooks";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous";

type Election = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  owner_admin_id: string;
  published_at: string | null;
};

type Profile = { display_name: string; role: "admin" | "voter"; admin_id: string | null };

export function DashboardClient() {
  const [temporarySession, setTemporarySession] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [elections, setElections] = useState<Election[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const supabase = createClient();
        await ensureAnonymousSession();
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        if (!user) {
          if (active) setLoading(false);
          return;
        }
        const [{ data: profileData, error: profileError }, { data: electionData, error: electionError }] = await Promise.all([
          supabase.from("profiles").select("display_name,role,admin_id").single(),
          supabase.from("elections").select("id,title,starts_at,ends_at,owner_admin_id,published_at").order("starts_at", { ascending: true }),
        ]);
        if (profileError) throw profileError;
        if (electionError) throw electionError;
        if (active) {
          setTemporarySession(true);
          setUserId(user.id);
          setProfile(profileData as Profile);
          setElections((electionData ?? []) as Election[]);
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load your dashboard.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  const mine = profile?.role === "admin"
    ? elections.filter((election) => election.owner_admin_id === userId)
    : elections;

  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <div className="flex items-center gap-4">
          <Link className="quiet-link hidden sm:inline-flex" href="/privacy"><CircleHelp size={15} /> Security & privacy</Link>
        </div>
      </header>
      <section className="page-wrap py-12">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="section-kicker">YOUR CAMPUS</p>
            <h1 className="mt-2 text-4xl font-extrabold tracking-tight">{profile?.role === "admin" ? "Election dashboard" : "Your elections"}</h1>
            <p className="mt-2 text-sm text-slate-500">{temporarySession ? "Using a temporary demo session" : "Preparing your temporary session."}</p>
          </div>
          {temporarySession && <Link className="button button-primary" href="/admin/elections/new"><Plus size={16} /> Create election</Link>}
        </div>
        {error && <div className="alert mt-7" role="alert">{error}</div>}
        {loading ? (
          <div aria-live="polite" className="empty-state mt-9"><span>Loading your elections…</span></div>
        ) : !temporarySession ? (
          <div className="empty-state mt-9"><div><strong>Temporary session unavailable</strong><span>Anonymous sign-ins must be enabled in Supabase Authentication.</span></div></div>
        ) : !profile ? (
          <div className="empty-state mt-9"><div><strong>Profile unavailable</strong><span>Please refresh or contact the election administrator.</span></div></div>
        ) : profile.role === "voter" ? (
          <div className="mt-8">
            <div className="mb-5">
              <Link className="quiet-link" href="/admin/claim">I am an election admin <ArrowUpRight size={14} /></Link>
            </div>
            {mine.length === 0 ? <div className="empty-state"><div><strong>No elections yet</strong><span>When an election is shared with you, open its voter link to register.</span></div></div> : (
              <div className="grid gap-4 md:grid-cols-2">
                {mine.map((election) => <ElectionCard election={election} key={election.id} />)}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="admin-grid mt-8">
              <div className="stat-card"><p>Your admin ID</p><strong className="!text-xl">{profile.admin_id}</strong></div>
              <div className="stat-card"><p>Elections created</p><strong>{mine.length}</strong></div>
              <div className="stat-card"><p>Election tools</p><strong className="!text-xl">Ready</strong></div>
            </div>
            <div className="mt-8">
              <h2 className="mb-4 text-lg font-extrabold">Your elections</h2>
              {mine.length === 0
                ? <div className="empty-state"><div><strong>Your first election starts here</strong><span>Create your ballot, set the voting window, then share a private voter link.</span><Link className="button button-primary button-small mt-4" href="/admin/elections/new">Create election <ArrowUpRight size={13} /></Link></div></div>
                : <div className="grid gap-4 md:grid-cols-2">{mine.map((election) => <ElectionCard election={election} key={election.id} />)}</div>}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function ElectionCard({ election }: { election: Election }) {
  const now = useCurrentTime();
  const state = election.published_at
    ? "Results published"
    : now < Date.parse(election.starts_at) ? "Upcoming"
      : now < Date.parse(election.ends_at) ? "Voting open" : "Voting closed";
  const voterLink = typeof window !== "undefined" ? `${window.location.origin}/e/${election.id}` : "";

  async function generateLink() {
    if (!voterLink) return;
    try {
      await navigator.clipboard.writeText(voterLink);
    } catch {
      window.prompt("Copy this voter link:", voterLink);
    }
  }

  return (
    <div className="content-card block transition hover:border-blue-200">
      <div className="flex items-start justify-between gap-4">
        <div><p className="section-kicker">{state.toUpperCase()}</p><Link href={`/e/${election.id}`}><h3 className="mt-2 text-xl font-extrabold">{election.title}</h3></Link></div>
        <Link aria-label={`Open ${election.title}`} href={`/e/${election.id}`}><ArrowUpRight className="text-blue-600" size={18} /></Link>
      </div>
      <p className="mt-4 text-xs text-slate-500">Ends {new Date(election.ends_at).toLocaleString()}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="button button-outline button-small" onClick={() => void generateLink()} type="button">Generate link</button>
        <a
          className="button button-outline button-small"
          href={`https://wa.me/?text=${encodeURIComponent(`Register and vote in ${election.title}: ${voterLink}`)}`}
          rel="noreferrer"
          target="_blank"
        >
          WhatsApp
        </a>
      </div>
    </div>
  );
}
