import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Fingerprint,
  LockKeyhole,
  ShieldCheck,
  Vote,
} from "lucide-react";
import { Reveal } from "@/components/reveal";

const principles = [
  {
    icon: LockKeyhole,
    title: "Private by design",
    description: "A ballot is never stored beside a voter's identity.",
  },
  {
    icon: ShieldCheck,
    title: "One person, one vote",
    description: "Eligibility and election times are enforced by the database.",
  },
  {
    icon: Fingerprint,
    title: "No vote receipt",
    description: "Your confirmation never reveals or proves your choice.",
  },
];

export default function Home() {
  return (
    <main className="min-h-screen overflow-hidden bg-white">
      <header className="page-wrap flex h-20 items-center justify-between">
        <Link aria-label="Campus Ballot home" className="brand" href="/">
          <span className="brand-mark">
            <Vote aria-hidden="true" size={20} strokeWidth={2.5} />
          </span>
          <span>campus<span className="text-blue">ballot</span></span>
        </Link>
        <nav aria-label="Main navigation" className="flex items-center gap-3">
          <Link className="quiet-link hidden sm:inline-flex" href="#how-it-works">
            How it works
          </Link>
          <Link className="button button-outline button-small" href="/auth/sign-in">Sign in</Link>
        </nav>
      </header>

      <section className="hero page-wrap">
        <Reveal className="hero-copy">
          <div className="eyebrow"><span className="status-dot" /> STUDENT ELECTIONS, MADE CLEAR</div>
          <h1>Every voice.<br /><span className="text-blue">Counted with care.</span></h1>
          <p className="hero-description">
            A calmer, more private way to take part in the decisions that shape your campus.
          </p>
          <div className="hero-actions">
            <Link aria-describedby="create-election-note" className="button button-primary" href="/admin/elections/new">
              Create election <ArrowUpRight aria-hidden="true" size={17} />
            </Link>
            <a className="quiet-link" href="#how-it-works">How voting works <span aria-hidden="true">↓</span></a>
          </div>
          <p className="mt-3 text-xs text-slate-500" id="create-election-note">Sign in with an authorized admin account to create an election.</p>
          <div className="trust-note"><Check aria-hidden="true" size={16} /> Private ballots <span>·</span> No choice receipts</div>
        </Reveal>

        <Reveal aria-label="Example ballot preview" className="ballot-scene">
          <div className="scene-orbit scene-orbit-one" />
          <div className="scene-orbit scene-orbit-two" />
          <div className="ballot-card">
            <div className="ballot-topline">
              <span className="ballot-tag"><span className="status-dot" /> BALLOT PREVIEW</span>
              <span className="ballot-term">SAMPLE · STUDENT COUNCIL</span>
            </div>
            <div className="ballot-heading">
              <div>
                <p className="micro-label">YOUR CAMPUS, YOUR CHOICE</p>
                <h2>Choose your<br />next president</h2>
              </div>
              <div className="ballot-number">01<span> / 01</span></div>
            </div>
            <div className="candidate-preview selected">
              <span className="avatar avatar-blue">AM</span>
              <span className="candidate-name">Aarav Mehta<small>Forward Together</small></span>
              <span className="radio-selected"><Check size={14} /></span>
            </div>
            <div className="candidate-preview">
              <span className="avatar avatar-lilac">SK</span>
              <span className="candidate-name">Sara Khan<small>Campus First</small></span>
              <span className="radio-empty" />
            </div>
            <div className="candidate-preview">
              <span className="avatar avatar-mint">NO</span>
              <span className="candidate-name">None of the above<small>NOTA</small></span>
              <span className="radio-empty" />
            </div>
            <div className="ballot-footer">
              <span><LockKeyhole size={13} /> Your choice stays private</span>
              <span className="button button-primary button-mini">Review choice <ArrowUpRight size={13} /></span>
            </div>
          </div>
          <div className="floating-chip">
            <span className="chip-check"><Check size={15} strokeWidth={3} /></span>
            <span><strong>One vote</strong><small>per approved student</small></span>
          </div>
        </Reveal>
      </section>

      <section aria-label="Platform benefits" className="principles page-wrap" id="how-it-works">
        <div className="section-kicker">BUILT FOR TRUST</div>
        <div className="principle-grid">
          {principles.map(({ icon: Icon, title, description }, index) => (
            <article className="principle" key={title}>
              <span className="principle-icon"><Icon aria-hidden="true" size={20} /></span>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
              <span className="principle-index">0{index + 1}</span>
            </article>
          ))}
        </div>
      </section>

      <footer className="page-wrap footer">
        <Link className="brand brand-footer" href="/">
          <span className="brand-mark"><Vote aria-hidden="true" size={16} /></span>
          <span>campus<span className="text-blue">ballot</span></span>
        </Link>
        <p>Made for student voices. Designed for trust.</p>
        <Link className="footer-link" href="/privacy">Privacy & security</Link>
      </footer>
    </main>
  );
}
