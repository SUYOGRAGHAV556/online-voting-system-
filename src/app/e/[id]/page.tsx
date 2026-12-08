"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowUpRight, Check, Clock3, LockKeyhole, Vote } from "lucide-react";
import { voterRegistrationSchema, formatRemainingTime, isVotingOpen } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/client";
import { useCurrentTime } from "@/lib/hooks";
import { z } from "zod";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous";

type Election = { id: string; title: string; starts_at: string; ends_at: string; published_at: string | null };
type VoterState = { full_name: string; roll_number: string; age: number; department: string; approval_status: "pending" | "approved" | "rejected"; has_voted: boolean };
type Candidate = {
  id: string; name: string; photo_path: string | null; party: string | null;
  party_logo_path: string | null; is_nota: boolean;
};
type RegistrationInput = z.input<typeof voterRegistrationSchema>;
type RegistrationValues = z.output<typeof voterRegistrationSchema>;

export default function ElectionVoterPage({ params }: { params: Promise<{ id: string }> }) {
  const [electionId, setElectionId] = useState<string | null>(null);
  const [election, setElection] = useState<Election | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [voter, setVoter] = useState<VoterState | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [partyLogos, setPartyLogos] = useState<Record<string, string>>({});
  const [ballotLoaded, setBallotLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const now = useCurrentTime();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ballotLoadingRef = useRef(false);
  const { register, handleSubmit, formState: { errors } } = useForm<RegistrationInput, unknown, RegistrationValues>({
    resolver: zodResolver(voterRegistrationSchema),
    defaultValues: { fullName: "", rollNumber: "", age: undefined, department: "" },
  });

  const load = useCallback(async (id: string) => {
    setError(null);
    const supabase = createClient();
    await ensureAnonymousSession();
    const [{ data: { user }, error: authError }, { data: electionData, error: electionError }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("elections").select("id,title,starts_at,ends_at,published_at").eq("id", id).maybeSingle(),
    ]);
    if (authError) throw authError;
    if (electionError) throw electionError;
    if (!electionData) throw new Error("This election link is not available.");

    let voterState: VoterState | null = null;
    let candidatesData: Candidate[] = [];
    if (user) {
      const { data: voterData, error: voterError } = await supabase.rpc("get_voter_state", { p_election_id: id });
      if (voterError) throw voterError;
      voterState = (Array.isArray(voterData) ? voterData[0] : voterData) as VoterState | null;
      if (voterState?.approval_status === "approved" && !voterState.has_voted
        && isVotingOpen(electionData.starts_at, electionData.ends_at)) {
        const { data, error: candidateError } = await supabase.from("candidates")
          .select("id,name,photo_path,party,party_logo_path,is_nota,sort_order")
          .eq("election_id", id).order("sort_order", { ascending: true });
        if (candidateError) throw candidateError;
        candidatesData = (data ?? []) as Candidate[];
        setBallotLoaded(true);
      } else {
        setBallotLoaded(false);
      }
    } else {
      setBallotLoaded(false);
    }

    const photoEntries = await Promise.all(candidatesData.filter((candidate) => candidate.photo_path).map(async (candidate) => {
      const { data, error: photoError } = await supabase.storage
        .from("election-assets").createSignedUrl(candidate.photo_path!, 3600);
      if (photoError) throw photoError;
      return [candidate.id, data.signedUrl] as const;
    }));
    const logoEntries = await Promise.all(candidatesData.filter((candidate) => candidate.party_logo_path).map(async (candidate) => {
      const { data, error: logoError } = await supabase.storage
        .from("election-assets").createSignedUrl(candidate.party_logo_path!, 3600);
      if (logoError) throw logoError;
      return [candidate.id, data.signedUrl] as const;
    }));
    setUserId(user?.id ?? null);
    setElection(electionData as Election);
    setVoter(voterState);
    setCandidates(candidatesData);
    setPhotos(Object.fromEntries(photoEntries));
    setPartyLogos(Object.fromEntries(logoEntries));
  }, []);

  useEffect(() => {
    if (!electionId) return;
    const timer = window.setInterval(() => {
      load(electionId).catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Could not refresh voter status.");
      });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [electionId, load]);

  useEffect(() => {
    let active = true;
    void params.then(({ id }) => {
      setElectionId(id);
      load(id).catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load election.");
      }).finally(() => { if (active) setLoading(false); });
    });
    return () => { active = false; };
  }, [load, params]);

  const timeToStart = useMemo(() => election ? formatRemainingTime(election.starts_at, now) : null, [election, now]);
  const timeToEnd = useMemo(() => election ? formatRemainingTime(election.ends_at, now) : null, [election, now]);
  const isOpen = Boolean(election && isVotingOpen(election.starts_at, election.ends_at, now));
  const selectedCandidate = candidates.find((candidate) => candidate.id === selectedId);

  useEffect(() => {
    if (confirming && selectedCandidate && dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
    }
  }, [confirming, selectedCandidate]);

  useEffect(() => {
    if (!electionId || !election || voter?.approval_status !== "approved"
      || voter.has_voted || !isOpen || ballotLoaded || ballotLoadingRef.current) return;
    ballotLoadingRef.current = true;
    let started = false;
    const timer = window.setTimeout(() => {
      started = true;
      load(electionId)
        .catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : "Could not load the ballot.");
        })
        .finally(() => { ballotLoadingRef.current = false; });
    }, 0);
    return () => {
      if (!started) {
        window.clearTimeout(timer);
        ballotLoadingRef.current = false;
      }
    };
  }, [ballotLoaded, election, electionId, isOpen, load, voter]);

  async function registerVoter(values: RegistrationValues) {
    if (!electionId) return;
    setBusy(true);
    setError(null);
    const { error: registrationError } = await createClient().rpc("register_voter", {
      p_election_id: electionId,
      p_full_name: values.fullName,
      p_roll_number: values.rollNumber,
      p_age: values.age,
      p_department: values.department,
    });
    if (registrationError) {
      setError(registrationError.message);
    } else {
      setNotice("Registration received. Your status is pending admin review.");
      await load(electionId);
    }
    setBusy(false);
  }

  async function castVote() {
    if (!electionId || !selectedId) return;
    setBusy(true);
    setError(null);
    const { error: voteError } = await createClient().rpc("cast_vote", {
      p_election_id: electionId,
      p_candidate_id: selectedId,
    });
    if (voteError) {
      setError(voteError.message);
      setConfirming(false);
    } else {
      setVoter((current) => current ? { ...current, has_voted: true } : current);
      setCandidates([]);
      setPhotos({});
      setPartyLogos({});
      setSelectedId(null);
      setConfirming(false);
      setNotice(null);
    }
    setBusy(false);
  }

  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href="/dashboard"><ArrowLeft size={15} /> Dashboard</Link>
      </header>
      <section className="page-wrap max-w-3xl py-10">
        {loading ? <div aria-live="polite" className="empty-state">Loading your election…</div> : !election ? <div className="alert" role="alert">{error ?? "Election unavailable."}</div> : (
          <>
            <div className="content-card">
              <p className="section-kicker">STUDENT ELECTION</p>
              <h1 className="mt-2 text-4xl font-extrabold tracking-tight">{election.title}</h1>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
                <span>Opens {new Date(election.starts_at).toLocaleString()}</span>
                <span>Closes {new Date(election.ends_at).toLocaleString()}</span>
              </div>
              {error && <div className="alert mt-5" role="alert">{error}</div>}
              {notice && <div className="success-panel mt-5" role="status">{notice}</div>}

              {!userId ? (
                <div className="mt-8 rounded-2xl bg-[var(--soft)] p-6 text-center">
                  <LockKeyhole className="mx-auto text-blue-600" size={23} />
                  <h2 className="mt-3 text-lg font-extrabold">Preparing voter access</h2>
                  <p className="mt-1 text-sm text-slate-500">Creating a temporary session for this election.</p>
                  <button className="button button-primary mt-5" onClick={() => void load(election.id)} type="button">Continue</button>
                </div>
              ) : !voter ? (
                <form className="mt-8 grid gap-5 border-t border-slate-100 pt-7" onSubmit={handleSubmit(registerVoter)}>
                  <div><h2 className="text-xl font-extrabold">Register to vote</h2><p className="mt-1 text-sm text-slate-500">Your registration is reviewed before you can cast a ballot.</p></div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="field"><label htmlFor="full-name">Full name</label><input autoComplete="name" className="input" id="full-name" maxLength={100} {...register("fullName")} />{errors.fullName && <span className="error-text">{errors.fullName.message}</span>}</div>
                    <div className="field"><label htmlFor="roll-number">College roll number</label><input autoComplete="off" className="input" id="roll-number" maxLength={32} {...register("rollNumber")} />{errors.rollNumber && <span className="error-text">{errors.rollNumber.message}</span>}</div>
                    <div className="field"><label htmlFor="age">Age</label><input className="input" id="age" min={16} max={100} type="number" {...register("age")} />{errors.age && <span className="error-text">{errors.age.message}</span>}</div>
                    <div className="field"><label htmlFor="department">Department</label><input className="input" id="department" maxLength={100} placeholder="Computer Science" {...register("department")} />{errors.department && <span className="error-text">{errors.department.message}</span>}</div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-slate-500">Your choice is never linked to this registration.</span>
                    <button className="button button-primary" disabled={busy || now >= Date.parse(election.ends_at)} type="submit">{busy ? "Sending…" : "Submit registration"}</button>
                  </div>
                </form>
              ) : (
                <div className="mt-8 border-t border-slate-100 pt-7">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="section-kicker">VOTER STATUS</p>
                      <h2 className="mt-1 text-2xl font-extrabold">{voter.full_name}</h2>
                      <p className="mt-1 text-xs text-slate-500">Roll number {voter.roll_number} · Age {voter.age} · {voter.department}</p>
                    </div>
                    <span className={`status-badge status-${voter.approval_status}`}>{voter.approval_status}</span>
                  </div>

                  {voter.has_voted ? (
                    <div className="success-panel mt-6">
                      <strong className="block text-lg">Your vote is recorded.</strong>
                      <span className="mt-1 block">Your choice is not shown or saved as a receipt.</span>
                    </div>
                  ) : voter.approval_status === "rejected" ? (
                    <div className="alert mt-6">This registration was not approved. Contact your election administrator if you think this is an error.</div>
                  ) : voter.approval_status === "pending" ? (
                    <div className="mt-6 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                      Your registration is waiting for admin review.
                      <button className="button button-outline button-small mt-3" disabled={busy} onClick={() => { if (electionId) void load(electionId); }} type="button">Refresh status</button>
                    </div>
                  ) : isOpen ? (
                    <div className="mt-7">
                      <div className="timer-card mb-6 flex items-center justify-between gap-4">
                        <div><strong>{timeToEnd && formatCountdown(timeToEnd)}</strong><span>Time left to vote</span></div>
                        <Clock3 className="text-blue-600" size={22} />
                      </div>
                      <div className="mb-4"><h2 className="text-xl font-extrabold">Make your choice</h2><p className="mt-1 text-sm text-slate-500">Choose one candidate. You can review before casting.</p></div>
                      <div aria-label="Candidates" className="grid gap-3">
                        {candidates.map((candidate) => (
                          <button aria-pressed={selectedId === candidate.id} className="candidate-card w-full text-left" key={candidate.id} onClick={() => setSelectedId(candidate.id)} type="button" style={{ borderColor: selectedId === candidate.id ? "#2457f5" : undefined, background: selectedId === candidate.id ? "#f7f9ff" : undefined }}>
                            {photos[candidate.id] ? <Image alt="" className="candidate-photo" height={58} src={photos[candidate.id]} unoptimized width={58} /> : <span aria-hidden="true" className="candidate-photo grid place-items-center text-slate-400"><Vote size={20} /></span>}
                            <span className="candidate-card-name">{candidate.name}<small>{partyLogos[candidate.id] && <Image alt="" className="party-logo-preview" height={18} src={partyLogos[candidate.id]} unoptimized width={18} />}{candidate.is_nota ? "NOTA · None of the above" : candidate.party || "Independent"}</small></span>
                            <span className="radio-control">{selectedId === candidate.id && <Check size={13} />}</span>
                          </button>
                        ))}
                      </div>
                      <button className="button button-primary mt-6 w-full sm:w-auto" disabled={!selectedId} onClick={() => setConfirming(true)} type="button">Review selection</button>
                    </div>
                  ) : now < Date.parse(election.starts_at) ? (
                    <div className="timer-card mt-6">
                      <strong>{timeToStart && formatCountdown(timeToStart)}</strong>
                      <span>Until voting opens</span>
                      <p className="mt-2 text-xs text-slate-500">Your ballot will be available when the election starts.</p>
                    </div>
                  ) : (
                    <div className="mt-6 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Voting is closed. Results will be shared after the election administrator publishes them.</div>
                  )}
                </div>
              )}
              {election.published_at && <Link className="button button-outline mt-6" href={`/e/${election.id}/results`}>View published results <ArrowUpRight size={14} /></Link>}
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 px-2">
              <p className="flex items-center gap-2 text-xs text-slate-500"><LockKeyhole size={14} className="text-emerald-700" /> No receipt of your choice is created.</p>
              <Link className="quiet-link" href={`/e/${election.id}/complaint`}>File an anonymous complaint <ArrowUpRight size={14} /></Link>
            </div>
          </>
        )}
      </section>
      {confirming && selectedCandidate && (
        <dialog
          aria-labelledby="confirm-title"
          aria-modal="true"
          className="confirm-dialog"
          onCancel={(event) => { event.preventDefault(); setConfirming(false); }}
          ref={dialogRef}
        >
            <p className="section-kicker">FINAL CHECK</p>
            <h2 className="mt-2 text-2xl font-extrabold" id="confirm-title">Cast this vote?</h2>
            <p className="mt-2 text-sm text-slate-500">Your selected candidate is</p>
            <div className="candidate-card mt-4 cursor-default">
              {photos[selectedCandidate.id] ? <Image alt="" className="candidate-photo" height={58} src={photos[selectedCandidate.id]} unoptimized width={58} /> : <span className="candidate-photo" />}
              <span className="candidate-card-name">{selectedCandidate.name}<small>{selectedCandidate.is_nota ? "NOTA" : selectedCandidate.party || "Independent"}</small></span>
            </div>
            <p className="mt-4 text-xs leading-5 text-slate-500">Once cast, your vote cannot be changed. Your choice is never shown again.</p>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button className="button button-outline" disabled={busy} onClick={() => setConfirming(false)} type="button">Go back</button>
              <button className="button button-primary" disabled={busy} onClick={() => void castVote()} type="button">{busy ? "Casting…" : "Confirm vote"}</button>
            </div>
        </dialog>
      )}
    </main>
  );
}

function formatCountdown(value: ReturnType<typeof formatRemainingTime>) {
  const days = value.days > 0 ? `${value.days}d ` : "";
  return `${days}${String(value.hours).padStart(2, "0")}:${String(value.minutes).padStart(2, "0")}:${String(value.seconds).padStart(2, "0")}`;
}
