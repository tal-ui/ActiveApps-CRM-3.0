import { Link } from "react-router-dom";
import { renderMarkdown } from "../lib/markdown";
import { PRIVACY_POLICY, PRIVACY_UPDATED } from "../lib/privacyPolicy";

/** Public — no sign-in — because App Review and clients need to read it. */
export default function Privacy() {
  return (
    <div className="min-h-screen px-4 py-10 relative overflow-hidden">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-[radial-gradient(ellipse,var(--mint-a08),transparent_70%)]" />

      <div className="relative w-full max-w-2xl mx-auto">
        <div className="flex flex-col items-center mb-8">
          <img src="/aa-logo.png" alt="ActiveApps" className="w-12 h-12 rounded mb-4 glow-mint" />
          <div className="text-xl">
            <span className="font-[var(--font-heading)] font-bold text-[var(--text-light)]">
              ACTIVE
            </span>
            <span className="font-[var(--font-heading)] font-bold text-[var(--mint)]">
              APPS
            </span>
          </div>
        </div>

        <article className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-xl)] p-7">
          <h1 className="font-[var(--font-heading)] font-bold text-2xl text-[var(--foreground)]">
            Privacy Policy
          </h1>
          <p className="label-mono mt-1 mb-6">ActiveApps CRM · Last updated {PRIVACY_UPDATED}</p>
          <div className="rich-text-content text-sm text-[var(--text-light)] leading-relaxed">
            {renderMarkdown(PRIVACY_POLICY)}
          </div>
        </article>

        <p className="text-center text-xs text-[var(--text-muted)] mt-6">
          <Link to="/login" className="hover:text-[var(--mint)] transition-colors">
            Sign in to ActiveApps CRM
          </Link>
        </p>
      </div>
    </div>
  );
}
