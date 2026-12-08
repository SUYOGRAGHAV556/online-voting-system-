"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, MessageSquareWarning, Trophy, Vote } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Result = {
  election_title: string;
  candidate_id: string;
  candidate_name: string;
  party: string | null;
  photo_path: string | null;
  vote_count: number;
  approved_count: number;
  voted_count: number;
  complaint_count: number;
  is_nota: boolean;
};

export default function ResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const [electionId, setElectionId] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void params.then(async ({ id }) => {
      try {
        if (active) setElectionId(id);
        const { data, error: resultsError } = await createClient().rpc("get_public_results", { p_election_id: id });
        if (resultsError) throw resultsError;
        const rows = (data ?? []) as Result[];
        const photoEntries = await Promise.all(rows.filter((row) => row.photo_path).map(async (row) => {
          const { data: urlData, error: photoError } = await createClient().storage
            .from("election-assets").createSignedUrl(row.photo_path!, 3600);
          if (photoError) throw photoError;
          return [row.candidate_id, urlData.signedUrl] as const;
        }));
        if (active) {
          setResults(rows);
          setPhotos(Object.fromEntries(photoEntries));
        }
      } catch {
        if (active) setError("Results are not available yet. The election must close and the admin must publish them.");
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => { active = false; };
  }, [params]);

  const highestCount = useMemo(() => Math.max(0, ...results.map((row) => row.vote_count)), [results]);
  const winners = results.filter((row) => row.vote_count === highestCount && highestCount > 0);
  const approved = results[0]?.approved_count ?? 0;
  const voted = results[0]?.voted_count ?? 0;
  const complaintCount = results[0]?.complaint_count ?? 0;
  const turnoutPercent = approved > 0 ? Math.round((voted / approved) * 100) : 0;

  async function downloadPdf() {
    const { jsPDF } = await import("jspdf");
    const document = new jsPDF();
    const title = results[0]?.election_title ?? "Election results";
    document.setFontSize(18);
    document.text(title, 18, 22);
    document.setFontSize(11);
    document.text(winners.length > 1
      ? `Tie: ${winners.map((winner) => winner.candidate_name).join(", ")}`
      : winners[0] ? `Winner: ${winners[0].candidate_name}` : "No votes were cast", 18, 34);
    document.text(`Turnout: ${voted} of ${approved} approved voters (${turnoutPercent}%)`, 18, 43);
    document.text(`Coercion complaints: ${complaintCount}`, 18, 52);
    let y = 67;
    for (const row of results) {
      document.text(`${row.candidate_name}${row.party ? ` — ${row.party}` : ""}: ${row.vote_count} votes`, 18, y);
      y += 9;
    }
    document.setFontSize(8);
    document.text("Choice is not linked to voter identity. Database operators, logs, or backups may still weaken anonymity.", 18, y + 8, { maxWidth: 175 });
    document.save("campus-ballot-results.pdf");
  }

  return (
    <main className="min-h-screen bg-[var(--soft)]">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link className="brand" href="/"><span className="brand-mark"><Vote size={19} /></span><span>campus<span className="text-blue">ballot</span></span></Link>
        <Link className="quiet-link" href="/dashboard"><ArrowLeft size={15} /> Elections</Link>
      </header>
      <section className="page-wrap max-w-4xl py-10">
        {loading ? <div aria-live="polite" className="empty-state">Loading published results…</div> : error ? (
          <div className="content-card text-center"><div className="alert">{error}</div><Link className="button button-outline mt-5" href="/dashboard">Back to elections</Link></div>
        ) : results.length === 0 ? <div className="empty-state"><div><strong>No votes were cast</strong><span>There are no candidate totals to show.</span></div></div> : (
          <>
            <div className="content-card">
              <p className="section-kicker">OFFICIAL RESULTS</p>
              <h1 className="mt-2 text-4xl font-extrabold tracking-tight">{results[0].election_title}</h1>
              <div className="mt-7 rounded-2xl bg-[#f5f7ff] p-6">
                <div className="flex items-center gap-3 text-blue-700"><Trophy size={21} /><span className="text-xs font-extrabold uppercase tracking-wider">{winners.length > 1 ? "Tie" : winners[0] ? "Winner" : "No votes cast"}</span></div>
                <h2 className="mt-2 text-3xl font-extrabold tracking-tight">
                  {winners.length > 1 ? winners.map((winner) => winner.candidate_name).join(" & ") : winners[0]?.candidate_name ?? "No votes"}
                </h2>
                {winners.length === 1 && <p className="mt-1 text-sm text-slate-500">{winners[0].is_nota ? "NOTA received the most votes" : winners[0].party || "Independent"}</p>}
              </div>
              <div className="admin-grid mt-6">
                <div className="stat-card"><p>Votes counted</p><strong>{voted}</strong></div>
                <div className="stat-card"><p>Turnout</p><strong>{turnoutPercent}%</strong></div>
                <div className="stat-card"><p>Coercion reports</p><strong>{complaintCount}</strong></div>
              </div>
              <div className="mt-7">
                <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-extrabold">Candidate results</h2><span className="text-xs text-slate-500">{approved} approved voters</span></div>
                {results.map((row) => {
                  const percentage = voted > 0 ? Math.round((row.vote_count / voted) * 100) : 0;
                  return (
                    <div className="result-row" key={row.candidate_id}>
                      {photos[row.candidate_id] ? <Image alt="" className="candidate-photo !h-12 !w-12" height={48} src={photos[row.candidate_id]} unoptimized width={48} /> : <span className="candidate-photo" />}
                      <div><p className="result-name">{row.candidate_name}<small>{row.is_nota ? "NOTA" : row.party || "Independent"}</small></p><div aria-label={`${percentage}% of total votes`} className="bar-track mt-2"><div className="bar-fill" style={{ width: `${percentage}%` }} /></div></div>
                      <p className="result-votes">{row.vote_count}<small className="block text-[10px] font-medium text-slate-500">{percentage}%</small></p>
                    </div>
                  );
                })}
              </div>
              <div className="mt-8 border-t border-slate-100 pt-6">
                <div className="flex items-center justify-between gap-4"><div><p className="section-kicker">AGGREGATE TURNOUT</p><p className="mt-1 text-sm font-bold">{voted} of {approved} approved voters</p></div><strong className="text-xl font-extrabold text-blue-700">{turnoutPercent}%</strong></div>
                <div aria-label={`Turnout ${turnoutPercent}%`} className="bar-track mt-3 h-3"><div className="bar-fill" style={{ width: `${turnoutPercent}%` }} /></div>
              </div>
              <p className="mt-8 flex items-start gap-2 rounded-xl bg-slate-50 p-4 text-xs leading-5 text-slate-600"><MessageSquareWarning className="mt-0.5 shrink-0 text-amber-600" size={16} />No ballot rows or choice receipts are stored. Database owners, infrastructure logs, WAL, or backups could still weaken anonymity.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button className="button button-primary" onClick={() => void downloadPdf()} type="button"><Download size={15} /> Download PDF</button>
                {electionId && <Link className="button button-outline" href={`/e/${electionId}/complaint`}>Anonymous complaint</Link>}
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
