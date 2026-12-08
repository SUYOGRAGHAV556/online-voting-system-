"use client";

import Image from "next/image";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Check, Copy, ExternalLink, ImagePlus, Play, Square, Trash2, Upload, Users, Vote, X } from "lucide-react";
import { candidateSchema } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/client";
import { useBrowserOrigin, useCurrentTime } from "@/lib/hooks";
import { z } from "zod";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous";

type Election = { id: string; owner_admin_id: string; title: string; starts_at: string; ends_at: string; published_at: string | null };
type Candidate = {
  id: string; election_id: string; name: string; photo_path: string | null;
  party: string | null; party_logo_path: string | null; is_nota: boolean; sort_order: number;
};
type Registration = {
  user_id: string; full_name: string; roll_number: string; age: number | null; department: string | null; approval_status: "pending" | "approved" | "rejected";
};
type Totals = { registered_count: number; approved_count: number; voted_count: number };
type CandidateValues = z.input<typeof candidateSchema>;

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxImageBytes = 5 * 1024 * 1024;

export default function AdminElectionPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const [electionId, setElectionId] = useState<string | null>(null);
  const [election, setElection] = useState<Election | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidateImages, setCandidateImages] = useState<Record<string, string>>({});
  const [partyLogos, setPartyLogos] = useState<Record<string, string>>({});
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [eligibleRolls, setEligibleRolls] = useState<Set<string>>(new Set());
  const [totals, setTotals] = useState<Totals | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [photo, setPhoto] = useState<File | null>(null);
  const [partyLogo, setPartyLogo] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const origin = useBrowserOrigin();
  const now = useCurrentTime();

  const load = useCallback(async (id: string) => {
    setError(null);
    const supabase = createClient();
    await ensureAnonymousSession();
    const [{ data: { user }, error: authError }, { data: electionData, error: electionError }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("elections").select("id,owner_admin_id,title,starts_at,ends_at,published_at").eq("id", id).maybeSingle(),
    ]);
    if (authError) throw authError;
    if (electionError) throw electionError;
    if (!user) throw new Error("A temporary administrator session is unavailable.");
    if (!electionData) throw new Error("This election was not found.");
    if ((electionData as Election).owner_admin_id !== user.id) {
      throw new Error("You do not have administrator access to this election.");
    }

    const [
      { data: candidateData, error: candidateError },
      { data: voterData, error: voterError },
      { data: eligibleData, error: eligibleError },
      { data: turnoutData, error: turnoutError },
    ] = await Promise.all([
      supabase.from("candidates").select("id,election_id,name,photo_path,party,party_logo_path,is_nota,sort_order").eq("election_id", id).order("sort_order", { ascending: true }),
      supabase.from("voter_registrations").select("user_id,full_name,roll_number,age,department,approval_status").eq("election_id", id).order("full_name"),
      supabase.from("eligible_roll_numbers").select("roll_number").eq("election_id", id),
      supabase.rpc("admin_turnout", { p_election_id: id }),
    ]);
    if (candidateError) throw candidateError;
    if (voterError) throw voterError;
    if (eligibleError) throw eligibleError;
    if (turnoutError) throw turnoutError;

    const loadedCandidates = (candidateData ?? []) as Candidate[];
    const imageEntries = await Promise.all(loadedCandidates.filter((candidate) => candidate.photo_path).map(async (candidate) => {
      const { data, error: imageError } = await supabase.storage
        .from("election-assets").createSignedUrl(candidate.photo_path!, 3600);
      if (imageError) throw imageError;
      return [candidate.id, data.signedUrl] as const;
    }));
    const logoEntries = await Promise.all(loadedCandidates.filter((candidate) => candidate.party_logo_path).map(async (candidate) => {
      const { data, error: logoError } = await supabase.storage
        .from("election-assets").createSignedUrl(candidate.party_logo_path!, 3600);
      if (logoError) throw logoError;
      return [candidate.id, data.signedUrl] as const;
    }));
    setElection(electionData as Election);
    setCandidates(loadedCandidates);
    setCandidateImages(Object.fromEntries(imageEntries));
    setPartyLogos(Object.fromEntries(logoEntries));
    setRegistrations((voterData ?? []) as Registration[]);
    setEligibleRolls(new Set((eligibleData ?? []).map((row: { roll_number: string }) => row.roll_number)));
    setTotals((Array.isArray(turnoutData) ? turnoutData[0] : turnoutData) as Totals | null);
  }, []);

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

  const pendingRows = useMemo(() => registrations.filter((row) => row.approval_status === "pending"), [registrations]);
  const votingOpen = Boolean(election && now >= Date.parse(election.starts_at) && now < Date.parse(election.ends_at));
  const resultsLive = Boolean(election?.published_at);
  const ballotEditable = Boolean(election && now < Date.parse(election.starts_at) && !resultsLive);

  async function review(ids: string[], status: "approved" | "rejected") {
    if (!electionId || ids.length === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const { data, error: reviewError } = await createClient().rpc("admin_review_voters", {
      p_election_id: electionId, p_user_ids: ids, p_status: status,
    });
    if (reviewError) setError(reviewError.message);
    else {
      setNotice(`${data ?? ids.length} voter${data === 1 ? "" : "s"} ${status}.`);
      setSelected(new Set());
      await load(electionId);
    }
    setBusy(false);
  }

  async function importRolls(file?: File) {
    if (!file || !electionId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("CSV must be 2 MB or smaller.");
      const raw = await file.text();
      const values = raw.split(/\r?\n/).map((line) => line.split(/[,;\t]/, 1)[0].trim().replace(/^"|"$/g, "").toUpperCase())
        .filter((value) => value.length > 0 && value !== "ROLL_NUMBER" && value !== "ROLL NO");
      if (values.length === 0 || values.length > 20_000) throw new Error("Choose a CSV with 1–20,000 roll numbers.");
      const { data, error: importError } = await createClient().rpc("admin_import_eligible_roll_numbers", {
        p_election_id: electionId, p_roll_numbers: values,
      });
      if (importError) throw importError;
      setNotice(`${data ?? 0} eligible roll numbers added.`);
      await load(electionId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not import this CSV.");
    } finally {
      setBusy(false);
    }
  }

  async function saveCandidate(values: CandidateValues) {
    if (!electionId) return;
    const photoError = photo ? validateImage(photo) : null;
    const logoError = partyLogo ? validateImage(partyLogo) : null;
    if (photoError || logoError) {
      setError(photoError ?? logoError);
      return;
    }
    const [photoContentError, logoContentError] = await Promise.all([
      photo ? validateImageContent(photo) : Promise.resolve(null),
      partyLogo ? validateImageContent(partyLogo) : Promise.resolve(null),
    ]);
    if (photoContentError || logoContentError) {
      setError(photoContentError ?? logoContentError);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const supabase = createClient();
    try {
      const photoPath = photo ? await uploadImage(supabase, electionId, photo) : null;
      const logoPath = partyLogo ? await uploadImage(supabase, electionId, partyLogo) : null;
      const { error: saveError } = await supabase.rpc("admin_save_candidate", {
        p_election_id: electionId,
        p_candidate_id: null,
        p_name: values.name,
        p_photo_path: photoPath,
        p_party: values.party || null,
        p_party_logo_path: logoPath,
      });
      if (saveError) throw saveError;
      resetCandidate();
      setNotice("Candidate added to the ballot.");
      await load(electionId);
    } catch (reason) {
      if (reason instanceof Error) setError(reason.message);
      else if (typeof reason === "object" && reason !== null && "message" in reason) {
        setError(String((reason as { message: unknown }).message));
      } else {
        setError("Could not save this candidate.");
      }
    } finally {
      setBusy(false);
    }
  }

  const candidateForm = useForm<CandidateValues>({
    resolver: zodResolver(candidateSchema),
    defaultValues: { name: "", party: "", photo: null, partyLogo: null },
  });
  const resetCandidate = () => {
    candidateForm.reset({ name: "", party: "", photo: null, partyLogo: null });
    setPhoto(null);
    setPartyLogo(null);
    const photoInput = document.getElementById("candidate-photo") as HTMLInputElement | null;
    const logoInput = document.getElementById("party-logo") as HTMLInputElement | null;
    if (photoInput) photoInput.value = "";
    if (logoInput) logoInput.value = "";
  };

  async function copyVoterLink() {
    if (!electionId) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/e/${electionId}`);
      setNotice("Voter link generated and copied.");
    } catch {
      setError("Clipboard access was denied. Copy the voter link from your browser address bar.");
    }
  }

  async function copyResultsLink() {
    if (!electionId) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/e/${electionId}/results`);
      setNotice("Public results link copied.");
    } catch {
      setError("Clipboard access was denied. Copy the results link from your browser address bar.");
    }
  }

  async function publishResults() {
    if (!electionId) return;
    setBusy(true);
    setError(null);
    const { error: publishError } = await createClient().rpc("admin_publish_results", { p_election_id: electionId });
    if (publishError) setError(publishError.message);
    else {
      setNotice("Results published.");
      await load(electionId);
    }
    setBusy(false);
  }

  async function startElection() {
    if (!electionId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const { error: startError } = await createClient().rpc("admin_start_election", {
      p_election_id: electionId,
    });
    if (startError) setError(startError.message);
    else {
      setNotice("Election started. Voting is now open.");
      await load(electionId);
    }
    setBusy(false);
  }

  async function stopElection() {
    if (!electionId) return;
    if (!window.confirm("Stop voting now? Students will no longer be able to vote.")) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const { error: stopError } = await createClient().rpc("admin_stop_election", {
      p_election_id: electionId,
    });
    if (stopError) setError(stopError.message);
    else {
      setNotice("Election stopped. Voting is now closed.");
      await load(electionId);
    }
    setBusy(false);
  }

  async function deleteElection() {
    if (!electionId) return;
    if (!window.confirm("Delete this election permanently? This cannot be undone.")) return;
    setBusy(true);
    setError(null);
    const { error: deleteError } = await createClient().rpc("admin_delete_election", {
      p_election_id: electionId,
    });
    if (deleteError) setError(deleteError.message);
    else router.push("/dashboard");
    setBusy(false);
  }

  const voterLink = electionId && origin ? `${origin}/e/${electionId}` : "";

  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href="/dashboard"><ArrowLeft size={15} /> Dashboard</Link>
      </header>
      <section className="page-wrap py-10">
        {loading ? <div className="empty-state">Loading election…</div> : !election ? <div className="alert">{error ?? "Election unavailable."}</div> : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div>
                <p className="section-kicker">ELECTION WORKSPACE</p>
                <h1 className="mt-2 text-4xl font-extrabold tracking-tight">{election.title}</h1>
                <p className="mt-2 text-sm text-slate-500">{new Date(election.starts_at).toLocaleString()} — {new Date(election.ends_at).toLocaleString()}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`status-badge ${votingOpen ? "status-approved" : ""}`}>{election.published_at ? "Results published" : votingOpen ? "Voting open" : now < Date.parse(election.starts_at) ? "Upcoming" : "Voting closed"}</span>
                {!resultsLive && !votingOpen && now < Date.parse(election.ends_at) && (
                  <button className="button button-primary button-small" disabled={busy} onClick={() => void startElection()} type="button">
                    <Play size={14} /> Start election
                  </button>
                )}
                {votingOpen && !resultsLive && (
                  <button className="button button-outline button-small" disabled={busy} onClick={() => void stopElection()} type="button">
                    <Square size={14} /> Stop election
                  </button>
                )}
                {!votingOpen && !resultsLive && (
                  <button className="button button-outline button-small" disabled={busy} onClick={() => void deleteElection()} type="button">
                    <Trash2 size={14} /> Delete election
                  </button>
                )}
              </div>
            </div>
            {error && <div className="alert mt-6" role="alert">{error}</div>}
            {notice && <div className="success-panel mt-6" role="status">{notice}</div>}

            <div className="admin-grid mt-7">
              <div className="stat-card"><p>Registered voters</p><strong>{totals?.registered_count ?? "—"}</strong></div>
              <div className="stat-card"><p>Approved</p><strong>{totals?.approved_count ?? "—"}</strong></div>
              <div className="stat-card"><p>Total turnout</p><strong>{totals?.voted_count ?? "—"}</strong><p className="mt-1">Aggregate only. Individual voting status is hidden.</p></div>
            </div>

            <div className="mt-8 grid gap-6 lg:grid-cols-[1.4fr_.8fr]">
              <div className="content-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="section-kicker">BALLOT PREVIEW</p><h2 className="mt-1 text-xl font-extrabold">Student ballot</h2><p className="mt-1 text-xs text-slate-500">This is the candidate order students will see.</p></div>
                  {election.published_at && <Link className="button button-outline button-small" href={`/e/${election.id}/results`}>View public results <ExternalLink size={14} /></Link>}
                </div>
                <div className="mt-4 grid gap-3">
                  {candidates.map((candidate) => (
                    <div className="candidate-card cursor-default" key={candidate.id}>
                      {candidateImages[candidate.id] ? <Image alt={candidate.name} className="candidate-photo" height={58} src={candidateImages[candidate.id]} unoptimized width={58} /> : <span aria-hidden="true" className="candidate-photo grid place-items-center text-slate-400"><Users size={20} /></span>}
                      <span className="candidate-card-name">{candidate.name}<small>{partyLogos[candidate.id] && <Image alt="" className="party-logo-preview" height={18} src={partyLogos[candidate.id]} unoptimized width={18} />}{candidate.is_nota ? "NOTA" : candidate.party || "Independent"}</small></span>
                      {candidate.is_nota && <span className="status-badge">Required</span>}
                    </div>
                  ))}
                  {candidates.length === 0 && <div className="empty-state">No candidates have been added.</div>}
                </div>
                {ballotEditable && (
                  <form className="mt-7 grid gap-4 border-t border-slate-100 pt-6" onSubmit={candidateForm.handleSubmit(saveCandidate)}>
                    <div><p className="section-kicker">ADD CANDIDATE</p><h3 className="mt-1 text-lg font-extrabold">Build the ballot</h3></div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="field"><label htmlFor="candidate-name">Candidate name</label><input className="input" id="candidate-name" maxLength={100} {...candidateForm.register("name")} />{candidateForm.formState.errors.name && <span className="error-text">{candidateForm.formState.errors.name.message}</span>}</div>
                      <div className="field"><label htmlFor="candidate-party">Party (optional)</label><input className="input" id="candidate-party" maxLength={80} {...candidateForm.register("party")} /></div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <ImageField id="candidate-photo" label="Candidate photo (optional)" file={photo} onChange={(file) => { setPhoto(file); candidateForm.setValue("photo", file, { shouldValidate: true }); }} />
                      <ImageField id="party-logo" label="Party logo (optional)" file={partyLogo} onChange={(file) => { setPartyLogo(file); candidateForm.setValue("partyLogo", file, { shouldValidate: true }); }} />
                    </div>
                    <div><button className="button button-primary" disabled={busy || candidateForm.formState.isSubmitting} type="submit">{busy ? "Saving…" : "Add candidate"}</button></div>
                  </form>
                )}
              </div>

              <aside className="grid content-start gap-6">
                <div className="content-card">
                  <p className="section-kicker">SHARE BALLOT</p>
                  <h2 className="mt-1 text-xl font-extrabold">Invite your voters</h2>
                  <p className="mt-2 break-all text-xs text-slate-500">{voterLink}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button className="button button-outline button-small" onClick={copyVoterLink} type="button"><Copy size={14} /> Generate link</button>
                    <a className="button button-outline button-small" href={`https://wa.me/?text=${encodeURIComponent(`Vote in ${election.title}: ${voterLink}`)}`} rel="noreferrer" target="_blank">WhatsApp <ExternalLink size={13} /></a>
                  </div>
                  <div className="mt-5 grid justify-items-center rounded-xl bg-white p-3">
                    {voterLink && <QRCodeSVG aria-label="QR code for voter link" size={140} value={voterLink} />}
                    <span className="mt-2 text-[10px] text-slate-500">Scan to open the voter link</span>
                  </div>
                </div>

                <div className="content-card">
                  <div className="flex items-center justify-between gap-4">
                    <div><p className="section-kicker">ELIGIBILITY</p><h2 className="mt-1 text-xl font-extrabold">Roll list</h2></div>
                    <Upload className="text-blue-600" size={20} />
                  </div>
                  <p className="mt-2 text-xs leading-5 text-slate-500">Upload a CSV with one roll number per row. Matching registrations get a badge; this list does not auto-approve anyone.</p>
                  <label className="button button-outline button-small mt-4 w-full cursor-pointer">
                    <Upload size={14} /> {busy ? "Working…" : "Upload CSV"}
                    <input accept=".csv,text/csv" className="sr-only" disabled={busy} onChange={(event) => { void importRolls(event.target.files?.[0]); event.currentTarget.value = ""; }} type="file" />
                  </label>
                  <p className="mt-2 text-[10px] text-slate-500">{eligibleRolls.size} eligible roll numbers loaded</p>
                </div>

                <div className="content-card">
                  <p className="section-kicker">RESULTS</p><h2 className="mt-1 text-xl font-extrabold">Publish when ready</h2>
                  <p className="mt-2 text-xs leading-5 text-slate-500">Results stay private until voting closes and you publish them.</p>
                  {resultsLive ? <div className="mt-4 flex flex-wrap gap-2">
                    <Link className="button button-outline button-small" href={`/e/${election.id}/results`}>Open results <ExternalLink size={13} /></Link>
                    <button className="button button-outline button-small" onClick={copyResultsLink} type="button"><Copy size={14} /> Copy link</button>
                    <a className="button button-outline button-small" href={`https://wa.me/?text=${encodeURIComponent(`Published results for ${election.title}: ${origin}/e/${election.id}/results`)}`} rel="noreferrer" target="_blank">WhatsApp <ExternalLink size={13} /></a>
                  </div> : (
                    <button className="button button-primary button-small mt-4" disabled={busy || now < Date.parse(election.ends_at)} onClick={() => void publishResults()} type="button">
                      {now < Date.parse(election.ends_at) ? "Available after close" : "Publish results"}
                    </button>
                  )}
                </div>
              </aside>
            </div>

            <div className="content-card mt-7">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div><p className="section-kicker">VOTER REVIEW</p><h2 className="mt-1 text-xl font-extrabold">Registrations</h2><p className="mt-1 text-xs text-slate-500">No individual voted/not-voted status is available here.</p></div>
                {pendingRows.length > 0 && <div className="flex gap-2">
                  <button className="button button-outline button-small" disabled={busy || selected.size === 0} onClick={() => void review([...selected], "rejected")} type="button"><X size={14} /> Reject selected</button>
                  <button className="button button-primary button-small" disabled={busy || selected.size === 0} onClick={() => void review([...selected], "approved")} type="button"><Check size={14} /> Approve selected</button>
                </div>}
              </div>
              {registrations.length === 0 ? <div className="empty-state mt-5"><div><strong>No registrations yet</strong><span>Share the voter link to invite students.</span></div></div> : (
                <div className="table-wrap mt-5">
                  <table className="data-table">
                    <thead><tr><th><span className="sr-only">Select</span></th><th>Name</th><th>Roll number</th><th>Age</th><th>Department</th><th>Eligibility</th><th>Status</th><th>Review</th></tr></thead>
                    <tbody>{registrations.map((row) => (
                      <tr key={row.user_id}>
                        <td>{row.approval_status === "pending" && <input aria-label={`Select ${row.full_name}`} checked={selected.has(row.user_id)} onChange={(event) => setSelected((current) => { const next = new Set(current); if (event.target.checked) next.add(row.user_id); else next.delete(row.user_id); return next; })} type="checkbox" />}</td>
                        <td>{row.full_name}</td><td>{row.roll_number}</td><td>{row.age ?? "—"}</td><td>{row.department ?? "—"}</td>
                        <td>{eligibleRolls.has(row.roll_number) ? <span className="status-badge status-approved">On roll list</span> : <span className="text-xs text-slate-400">Not matched</span>}</td>
                        <td><span className={`status-badge ${row.approval_status === "approved" ? "status-approved" : row.approval_status === "rejected" ? "status-rejected" : "status-pending"}`}>{row.approval_status}</span></td>
                        <td>{row.approval_status === "pending" && <div className="flex gap-2">
                          <button aria-label={`Approve ${row.full_name}`} className="button button-outline button-small" disabled={busy} onClick={() => void review([row.user_id], "approved")} type="button"><Check size={14} /></button>
                          <button aria-label={`Reject ${row.full_name}`} className="button button-outline button-small" disabled={busy} onClick={() => void review([row.user_id], "rejected")} type="button"><X size={14} /></button>
                        </div>}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function ImageField({ id, label, file, onChange, required = false }: {
  id: string; label: string; file: File | null; onChange: (file: File | null) => void; required?: boolean;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}{required ? " *" : ""}</label>
      <label className="button button-outline button-small w-full cursor-pointer justify-start">
        <ImagePlus size={14} /> {file?.name ?? "Choose JPG, PNG or WebP (max 5 MB)"}
        <input accept="image/jpeg,image/png,image/webp" className="sr-only" id={id} onChange={(event) => onChange(event.target.files?.[0] ?? null)} type="file" />
      </label>
      {file && validateImage(file) && <span className="error-text">{validateImage(file)}</span>}
    </div>
  );
}

function validateImage(file: File) {
  if (!imageTypes.has(file.type)) return "Use a JPEG, PNG or WebP image.";
  if (file.size > maxImageBytes) return "Image must be 5 MB or smaller.";
  return null;
}

async function validateImageContent(file: File) {
  try {
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const isPng = bytes.length >= 8
      && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
    const isJpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const isWebp = bytes.length >= 12
      && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
      && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if ((file.type === "image/png" && !isPng)
      || (file.type === "image/jpeg" && !isJpeg)
      || (file.type === "image/webp" && !isWebp)) {
      return "The file content does not match its image type.";
    }
    return null;
  } catch {
    return "Could not read the selected image.";
  }
}

async function uploadImage(supabase: ReturnType<typeof createClient>, electionId: string, file: File) {
  const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
  const path = `${electionId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from("election-assets").upload(path, file, {
    contentType: file.type,
    cacheControl: "3600",
    upsert: false,
  });
  if (error) throw error;
  return path;
}
