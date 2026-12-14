"use client";

import Link from "next/link";
import RequireAuth from "@/components/RequireAuth";
import ScreenHeader from "@/components/ScreenHeader";

const faqs = [
  {
    question: "How do snooker Elo and handicap work together?",
    answer:
      "Valid approved competitive snooker frames update Elo. Handicap is then reviewed from Elo rather than changing automatically after every win or loss.",
  },
  {
    question: "Is there a maximum handicap start?",
    answer:
      "Yes. The 2026/2027 Premier League has a maximum playing start of 40 points. Division 1 remains scratch match play while Elo is recorded in the background.",
  },
  {
    question: "Do no-shows or nominated players affect Elo or handicap?",
    answer:
      "No-shows and void outcomes are excluded. In a frame with one nominated player, only that player is excluded; the other player's result is rated against the nominated opponent's Elo.",
  },
  {
    question: "Where can I see current handicaps?",
    answer:
      "Use the Handicaps page for the current list, the Elo-to-handicap guide, and the rules applied to each division.",
  },
  {
    question: "When are Premier League handicaps reviewed?",
    answer:
      "Reviews are scheduled after fixture Weeks 1, 2, 3 and 4, then after every fourth fixture week: Weeks 8, 12, 16 and so on. Elo can change after an approved match, but the playing handicap normally stays the same between scheduled reviews. The League Secretary or Chairman can authorise a correction when needed. Division 1 matches remain scratch.",
  },
  {
    question: "Who can change a handicap?",
    answer:
      "The League Secretary, Chairman or Treasurer can run Elo reviews and apply manual corrections where league rules require it.",
  },
];

const guideSections = [
  {
    title: "Players",
    bullets: [
      "Use League Manager to view published fixtures, the league table, and the player table.",
      "Use Handicaps to see the current snooker handicap list and the Elo explanation.",
      "Open your player profile to see your current Elo, baseline handicap, current handicap, and history.",
    ],
  },
  {
    title: "Captains And Vice-Captains",
    bullets: [
      "Use Captain Results for pre-match lineups and result submission.",
      "Home teams should submit the result by default, with midnight on the following day as the submission deadline.",
      "Open the dedicated Captain / Vice-captain Guide for the full lineup, match-night, and correction workflow.",
      "WhatsApp should be treated as a backup or exception route only, not the normal reporting method.",
      "In handicapped doubles, team handicap is based on both players; the selected competition or league determines whether a start limit applies.",
      "Only approved results affect Elo, standings, and player records.",
    ],
  },
  {
    title: "League Officer Governance",
    bullets: [
      "League Secretary, League Chairman and League Treasurer share day-to-day league-management, result-approval and invoicing access.",
      "Use League Manager > Handicaps to run the Elo review and export the handicap list.",
      "Manual corrections remain available, but normal movement is driven by the Elo review flow.",
      "Use Signup Requests, Results Queue, and Notifications to manage the live system.",
      "Use League Team Registrations to share one no-login URL, track every team, and import submitted player rosters and captain roles. Private competition contacts are collected separately.",
      "Use Club Invoices after competition entries close and all entries are approved. Preview the club totals first, then generate one combined invoice naming every league team and competition entrant.",
      "System Owner is a separate platform role for backups, protected access, security, audit, and destructive controls.",
    ],
  },
];

export default function HelpPage() {
  return (
    <RequireAuth>
      <main className="min-h-screen bg-slate-100 p-4 sm:p-6">
        <div className="mx-auto max-w-5xl space-y-4">
          <ScreenHeader title="User Guide" eyebrow="Help" subtitle="League help, handicap explanations, and common questions." />

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Quick Guide</h2>
            <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-sky-900">Player Guide</p>
                  <p className="mt-1 text-sm text-sky-800">Account setup, fixtures, match night, competition entry, opponent contacts and what to do if something is wrong.</p>
                </div>
                <Link href="/player-guide" className="rounded-xl border border-sky-300 bg-white px-4 py-2 text-sm font-medium text-sky-900 hover:bg-sky-100">
                  Open player guide
                </Link>
                <Link href="/install" className="rounded-xl border border-sky-300 bg-white px-4 py-2 text-sm font-medium text-sky-900 hover:bg-sky-100">
                  Install the web app
                </Link>
                <Link href="/player-guide#competition-matches" className="rounded-xl border border-sky-300 bg-white px-4 py-2 text-sm font-medium text-sky-900 hover:bg-sky-100">
                  Competition guide
                </Link>
                <a href="/guides/Rack-and-Frame-Competition-Player-Guide-2026-27.docx" download className="rounded-xl border border-sky-300 bg-white px-4 py-2 text-sm font-medium text-sky-900 hover:bg-sky-100">
                  Download competition Word guide
                </a>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-900">Captain / Vice-captain Guide</p>
                  <p className="mt-1 text-sm text-emerald-800">The full operating guide for captains and vice-captains using lineups, notifications, and Captain Results.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href="/captain-guide" className="rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-medium text-emerald-900 hover:bg-emerald-100">
                    Open online guide
                  </Link>
                  <a href="/guides/Rack-and-Frame-Captain-and-Vice-Captain-Guide-2026-27.docx" download className="rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-medium text-emerald-900 hover:bg-emerald-100">
                    Download illustrated Word guide
                  </a>
                  <Link href="/captain-training" className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
                    Practise safely
                  </Link>
                </div>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-teal-900">League Officer Guides</p>
                  <p className="mt-1 text-sm text-teal-800">Responsibilities and workflows for the League Secretary, Chairman and Treasurer, including result approvals and club invoices.</p>
                </div>
                <Link href="/league-officer-guide" className="rounded-xl border border-teal-300 bg-white px-4 py-2 text-sm font-medium text-teal-900 hover:bg-teal-100">
                  Open officer guides
                </Link>
              </div>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              {guideSections.map((section) => (
                <div key={section.title} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">{section.title}</h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                    {section.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">FAQs</h2>
            <div className="mt-3 space-y-3">
              {faqs.map((faq) => (
                <div key={faq.question} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">{faq.question}</h3>
                  <p className="mt-1 text-sm text-slate-700">{faq.answer}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </RequireAuth>
  );
}
