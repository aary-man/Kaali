'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase/client';

interface HistoryStats {
  gamesPlayed: number;
  wins: number;
  losses: number;
  winRate: number;
  averageBid: number;
  totalPoints: number;
}

interface HistoryRow {
  game_id: string;
  game_code: string | null;
  hand_number: number;
  player_name: string | null;
  bid_amount: number | null;
  score_delta: number;
  running_total: number;
  trick_points_won: number;
  is_bidder: boolean;
  is_partner: boolean;
  did_win: boolean;
  created_at: string;
}

interface TrendPoint {
  idx: number;
  label: string;
  value: number;
  created_at: string;
}

interface GameSummaryRow {
  gameCode: string;
  hands: number;
  points: number;
  wins: number;
  losses: number;
  averageBid: number;
}

interface DashboardPayload {
  stats: HistoryStats;
  analytics: {
    cumulativeTrend: TrendPoint[];
    bidTrend: TrendPoint[];
    roleBreakdown: { bidder: number; partner: number; opponent: number };
    gameSummary: GameSummaryRow[];
  };
  history: HistoryRow[];
}

function MiniLineChart({
  points,
  positiveColor = '#e7ece9',
}: {
  points: TrendPoint[];
  positiveColor?: string;
}) {
  if (!points.length) {
    return <div className="text-sm text-[var(--muted)]">No data yet.</div>;
  }

  const width = 640;
  const height = 180;
  const minValue = Math.min(...points.map((p) => p.value));
  const maxValue = Math.max(...points.map((p) => p.value));
  const range = Math.max(1, maxValue - minValue);

  const path = points
    .map((p, i) => {
      const x = (i / Math.max(1, points.length - 1)) * (width - 20) + 10;
      const y = height - 10 - ((p.value - minValue) / range) * (height - 20);
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full rounded-xl bg-black/25">
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1="0" x2={width} y1={height * f} y2={height * f} stroke="rgba(255,255,255,0.06)" />
      ))}
      <polyline
        fill="none"
        stroke={positiveColor}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={path}
      />
    </svg>
  );
}

function RoleBar({
  label,
  value,
  total,
}: {
  label: string;
  value: number;
  total: number;
}) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--muted)]">
        <span>{label}</span>
        <span className="tabular-nums">
          {value} ({pct}%)
        </span>
      </div>
      <div className="h-2 rounded-full bg-white/10">
        <div className="h-2 rounded-full bg-gradient-to-r from-[#cfd8d3] to-[#ffffff]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function HistoryDashboardPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingDashboard, setLoadingDashboard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<DashboardPayload | null>(null);

  const loadDashboard = async (authUserId: string) => {
    setLoadingDashboard(true);
    setError(null);
    try {
      const res = await fetch(`/api/history?authUserId=${encodeURIComponent(authUserId)}`);
      const raw = await res.text();
      const data = raw ? JSON.parse(raw) : {};
      if (!res.ok) {
        const errorMsg = typeof data.error === 'string' ? data.error : 'Failed to fetch dashboard';
        const details = typeof data.details === 'string' ? data.details : '';
        setError([errorMsg, details].filter(Boolean).join(' - '));
        setPayload(null);
        return;
      }
      setPayload(data as DashboardPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch dashboard');
      setPayload(null);
    } finally {
      setLoadingDashboard(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setSession(data.session);
      setLoadingSession(false);
      if (data.session?.user?.id) {
        void loadDashboard(data.session.user.id);
      }
    };
    void init();

    const { data: authListener } = supabase.auth.onAuthStateChange((_evt, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user?.id) {
        void loadDashboard(nextSession.user.id);
      } else {
        setPayload(null);
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const latestRows = useMemo(() => payload?.history?.slice(0, 25) ?? [], [payload]);
  const roleTotal = payload
    ? payload.analytics.roleBreakdown.bidder +
      payload.analytics.roleBreakdown.partner +
      payload.analytics.roleBreakdown.opponent
    : 0;

  if (loadingSession) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-[var(--muted)]">
        <div className="spinner" />
        <div className="text-sm">Loading dashboard...</div>
      </div>
    );
  }

  if (!session?.user) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="panel fade-in w-full max-w-md p-8 text-center">
          <div className="mb-3 text-3xl">♠</div>
          <h1 className="font-display text-2xl font-semibold">Game History Dashboard</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">Please sign in with Google first to view your dashboard.</p>
          <Link href="/" className="btn btn-primary mt-6">
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  const stat = (label: string, value: string | number) => (
    <div className="panel p-4">
      <div className="eyebrow">{label}</div>
      <div className="mt-2 text-3xl font-semibold tabular-nums">{value}</div>
    </div>
  );

  return (
    <div className="min-h-dvh p-4 md:p-8">
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h1 className="font-display text-2xl font-semibold">Game History Dashboard</h1>
            <p className="text-sm text-[var(--muted)]">{session.user.email ?? 'Signed-in user'}</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => {
                if (session.user.id) void loadDashboard(session.user.id);
              }}
              className="btn btn-primary"
            >
              Refresh
            </button>
            <Link href="/" className="btn btn-ghost">
              Home
            </Link>
          </div>
        </div>

        {error && <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-200">{error}</div>}

        {loadingDashboard && !payload ? (
          <div className="panel flex items-center gap-3 p-6 text-[var(--muted)]">
            <div className="spinner !h-5 !w-5 !border-2" /> Loading data...
          </div>
        ) : payload ? (
          <>
            <section className="fade-in grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {stat('Games Played', payload.stats.gamesPlayed)}
              {stat('Wins', payload.stats.wins)}
              {stat('Losses', payload.stats.losses)}
              {stat('Win Rate', `${payload.stats.winRate}%`)}
              {stat('Average Bid', payload.stats.averageBid)}
              {stat('Total Points', payload.stats.totalPoints)}
            </section>

            <section className="grid gap-4 lg:grid-cols-2">
              <div className="panel p-5">
                <h2 className="eyebrow mb-3">Cumulative Points Trend</h2>
                <MiniLineChart points={payload.analytics.cumulativeTrend} />
              </div>
              <div className="panel p-5">
                <h2 className="eyebrow mb-4">Role Breakdown</h2>
                <div className="space-y-4">
                  <RoleBar label="As Bidder" value={payload.analytics.roleBreakdown.bidder} total={roleTotal} />
                  <RoleBar label="As Partner" value={payload.analytics.roleBreakdown.partner} total={roleTotal} />
                  <RoleBar label="As Opponent" value={payload.analytics.roleBreakdown.opponent} total={roleTotal} />
                </div>
              </div>
            </section>

            <section className="panel p-5">
              <h2 className="eyebrow mb-3">Per-Game Summary</h2>
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-sm">
                  <thead className="table-header">
                    <tr className="border-b border-[var(--border)] text-left">
                      <th className="px-3 py-2">Game</th>
                      <th className="px-3 py-2">Hands</th>
                      <th className="px-3 py-2">Points</th>
                      <th className="px-3 py-2">W/L</th>
                      <th className="px-3 py-2">Avg Bid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payload.analytics.gameSummary.length === 0 ? (
                      <tr>
                        <td className="px-3 py-4 text-[var(--muted)]" colSpan={5}>
                          No game summary yet.
                        </td>
                      </tr>
                    ) : (
                      payload.analytics.gameSummary.map((row) => (
                        <tr key={row.gameCode} className="border-b border-[var(--border)] last:border-0 hover:bg-white/[0.03]">
                          <td className="px-3 py-2.5 font-mono font-medium text-[var(--gold-soft)]">{row.gameCode}</td>
                          <td className="px-3 py-2.5">{row.hands}</td>
                          <td className="px-3 py-2.5 tabular-nums">{row.points}</td>
                          <td className="px-3 py-2.5">
                            {row.wins}/{row.losses}
                          </td>
                          <td className="px-3 py-2.5">{row.averageBid}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="panel p-5">
              <h2 className="eyebrow mb-3">Recent Hands</h2>
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-sm">
                  <thead className="table-header">
                    <tr className="border-b border-[var(--border)] text-left">
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Game</th>
                      <th className="px-3 py-2">Hand</th>
                      <th className="px-3 py-2">Role</th>
                      <th className="px-3 py-2">Bid</th>
                      <th className="px-3 py-2">Trick Points</th>
                      <th className="px-3 py-2">Score Delta</th>
                      <th className="px-3 py-2">Running Total</th>
                      <th className="px-3 py-2">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {latestRows.length === 0 ? (
                      <tr>
                        <td className="px-3 py-4 text-[var(--muted)]" colSpan={9}>
                          No hands recorded yet.
                        </td>
                      </tr>
                    ) : (
                      latestRows.map((row, idx) => {
                        const role = row.is_bidder ? 'Bidder' : row.is_partner ? 'Partner' : 'Opponent';
                        return (
                          <tr key={`${row.created_at}-${idx}`} className="border-b border-[var(--border)] last:border-0 hover:bg-white/[0.03]">
                            <td className="whitespace-nowrap px-3 py-2.5 text-[var(--muted)]">{new Date(row.created_at).toLocaleString()}</td>
                            <td className="px-3 py-2.5 font-mono">{row.game_code ?? row.game_id.slice(0, 8)}</td>
                            <td className="px-3 py-2.5">{row.hand_number}</td>
                            <td className="px-3 py-2.5">{role}</td>
                            <td className="px-3 py-2.5">{row.bid_amount ?? '-'}</td>
                            <td className="px-3 py-2.5">{row.trick_points_won}</td>
                            <td className={`px-3 py-2.5 font-semibold tabular-nums ${row.score_delta > 0 ? 'text-emerald-400' : row.score_delta < 0 ? 'text-red-400' : ''}`}>
                              {row.score_delta >= 0 ? '+' : ''}
                              {row.score_delta}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums">{row.running_total}</td>
                            <td className="px-3 py-2.5">
                              <span className={`chip ${row.did_win ? 'chip-green' : ''}`}>{row.did_win ? 'Win' : 'Loss'}</span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : (
          <div className="panel p-6 text-sm text-[var(--muted)]">No dashboard data yet.</div>
        )}
      </div>
    </div>
  );
}
