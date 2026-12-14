'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase/client';

export default function Home() {
  const [username, setUsername] = useState('');
  const [gameCode, setGameCode] = useState('');
  const [numPlayers, setNumPlayers] = useState<number>(5);
  const [turnTimeSeconds, setTurnTimeSeconds] = useState<number>(30);
  const [minimumBid, setMinimumBid] = useState<number>(75);
  const [isCreating, setIsCreating] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const router = useRouter();

  const minimumAllowedBid = numPlayers === 5 ? 75 : 150;

  useEffect(() => {
    let mounted = true;

    const initializeSession = async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setSession(data.session);
      setIsAuthLoading(false);

      const suggestedName =
        data.session?.user?.user_metadata?.full_name ||
        data.session?.user?.user_metadata?.name ||
        data.session?.user?.email?.split('@')[0] ||
        '';
      if (suggestedName && !username.trim()) {
        setUsername(String(suggestedName));
      }
    };

    void initializeSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      const suggestedName =
        nextSession?.user?.user_metadata?.full_name ||
        nextSession?.user?.user_metadata?.name ||
        nextSession?.user?.email?.split('@')[0] ||
        '';
      if (suggestedName && !username.trim()) {
        setUsername(String(suggestedName));
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [username]);

  const handleGoogleSignIn = async () => {
    setIsAuthBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) {
        alert(`Google sign-in failed: ${error.message}`);
      }
    } catch (error) {
      alert(`Google sign-in failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setIsAuthBusy(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        alert(`Sign out failed: ${error.message}`);
      }
    } catch (error) {
      alert(`Sign out failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleCreateGame = async () => {
    if (!username.trim()) {
      alert('Please enter a username');
      return;
    }
    if (numPlayers < 5 || numPlayers > 7) {
      alert('Number of players must be between 5 and 7');
      return;
    }
    if (turnTimeSeconds < 10 || turnTimeSeconds > 300) {
      alert('Turn time must be between 10 and 300 seconds');
      return;
    }
    if (minimumBid < minimumAllowedBid || minimumBid % 5 !== 0) {
      alert(`Minimum bid must be at least ${minimumAllowedBid} and in increments of 5`);
      return;
    }

    setIsCreating(true);
    // For now, we'll use a simple player ID
    // In production, you'd authenticate with Supabase first
    const playerId = `player-${Date.now()}`;
    localStorage.setItem('playerId', playerId);
    localStorage.setItem('username', username);

    try {
      const res = await fetch('/api/games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostId: playerId,
          numPlayers,
          username,
          turnTimeSeconds,
          minimumBid,
          authUserId: session?.user?.id ?? null,
        }),
      });

      const rawText = await res.text();
      let data: { game?: { id: string }; gameCode?: string; hostPlayerId?: string; error?: string; details?: string; hint?: string } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        alert(`Server error (${res.status}): ${rawText?.slice(0, 150) || 'Empty response'}`);
        return;
      }

      if (!res.ok) {
        const errorMsg = typeof data.error === 'string' ? data.error : 'Failed to create game';
        const details = typeof data.details === 'string' ? data.details : '';
        const hint = typeof data.hint === 'string' ? data.hint : '';
        alert([errorMsg, details, hint].filter(Boolean).join('\n\n'));
        console.error('Create game failed:', res.status, rawText?.slice(0, 400));
        return;
      }

      if (data.game) {
        if (data.hostPlayerId) {
          localStorage.setItem('playerId', data.hostPlayerId);
        }
        const roomCode = data.gameCode || data.game.id;
        router.push(`/game/${roomCode}`);
      } else {
        alert('Unexpected response from server');
        console.error('Unexpected response:', data);
      }
    } catch (error) {
      console.error('Error creating game:', error);
      alert(`Failed to create game: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinGame = () => {
    if (!username.trim()) {
      alert('Please enter a username');
      return;
    }
    if (!gameCode.trim()) {
      alert('Please enter a game code');
      return;
    }

    void (async () => {
      try {
        const res = await fetch(`/api/games/${gameCode}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            authUserId: session?.user?.id ?? null,
          }),
        });

        const rawText = await res.text();
        let data: { playerId?: string; error?: string; details?: string } = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          alert(`Join failed (${res.status}): ${rawText?.slice(0, 150) || 'Empty response'}`);
          return;
        }

        if (!res.ok || !data.playerId) {
          const errorMsg = typeof data.error === 'string' ? data.error : 'Failed to join game';
          const details = typeof data.details === 'string' ? data.details : '';
          alert([errorMsg, details].filter(Boolean).join('\n\n'));
          return;
        }

        localStorage.setItem('playerId', data.playerId);
        localStorage.setItem('username', username);
        router.push(`/game/${gameCode}`);
      } catch (error) {
        alert(`Failed to join game: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    })();
  };

  return (
    <div className="relative min-h-dvh overflow-hidden px-4 py-10 sm:py-16">
      <div className="relative z-10 mx-auto w-full max-w-5xl">
        <header className="fade-in mb-10 text-center">
          <h1 className="font-display text-5xl font-semibold tracking-tight sm:text-6xl">Kaali ki Raani</h1>
        </header>

        <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
          {/* Left: identity + host settings */}
          <div className="fade-in space-y-5">
            <section className="panel p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="eyebrow">Account</h2>
                {session?.user && <span className="chip chip-green">Signed in</span>}
              </div>
              {isAuthLoading ? (
                <div className="flex items-center gap-3 text-sm text-[var(--muted)]">
                  <div className="spinner !h-5 !w-5 !border-2" /> Checking login status...
                </div>
              ) : session?.user ? (
                <div className="space-y-3">
                  <p className="text-sm">
                    Signed in as <span className="font-semibold">{session.user.email ?? 'Google user'}</span>
                  </p>
                  <p className="text-xs text-[var(--muted)]">Use the dedicated /history page to view your full analytics dashboard.</p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Link href="/history" className="btn btn-ghost flex-1">
                      Open History Dashboard
                    </Link>
                    <button onClick={handleSignOut} disabled={isAuthBusy} className="btn btn-ghost flex-1">
                      {isAuthBusy ? 'Signing out...' : 'Sign Out'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-[var(--muted)]">Sign in with Google to unlock game history and stats.</p>
                  <button onClick={handleGoogleSignIn} disabled={isAuthBusy} className="btn btn-google w-full">
                    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
                      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
                      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24z" />
                      <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.4a12 12 0 0 0 0 10.8l4-3.1z" />
                      <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
                    </svg>
                    {isAuthBusy ? 'Redirecting...' : 'Continue with Google'}
                  </button>
                  <p className="text-xs text-[var(--muted)]">You can still create/join games as a guest without signing in.</p>
                </div>
              )}
            </section>

            <section className="panel p-5">
              <h2 className="eyebrow mb-4">Your name</h2>
              <label className="label" htmlFor="username">Username</label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="field"
                placeholder="Enter your username"
              />
            </section>
          </div>

          {/* Right: create / join */}
          <div className="fade-in space-y-5">
            <section className="panel p-5">
              <h2 className="eyebrow mb-4">Host a table</h2>
              <div className="space-y-4">
                <div>
                  <label className="label">Number of players</label>
                  <select
                    value={numPlayers}
                    onChange={(e) => {
                      const nextPlayers = Number(e.target.value);
                      setNumPlayers(nextPlayers);
                      const nextMinAllowed = nextPlayers === 5 ? 75 : 150;
                      if (minimumBid < nextMinAllowed) {
                        setMinimumBid(nextMinAllowed);
                      }
                    }}
                    className="field"
                  >
                    <option value={5}>5 players (1 deck)</option>
                    <option value={6}>6 players (2 decks)</option>
                    <option value={7}>7 players (2 decks)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Seconds per turn</label>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      step={5}
                      value={turnTimeSeconds}
                      onChange={(e) => setTurnTimeSeconds(Number(e.target.value))}
                      className="field"
                    />
                  </div>
                  <div>
                    <label className="label">Minimum bid</label>
                    <input
                      type="number"
                      min={minimumAllowedBid}
                      step={5}
                      value={minimumBid}
                      onChange={(e) => setMinimumBid(Number(e.target.value))}
                      className="field"
                    />
                  </div>
                </div>
                <p className="-mt-1 text-xs text-[var(--muted)]">
                  Must be at least {minimumAllowedBid} and in increments of 5.
                </p>

                <button onClick={handleCreateGame} disabled={isCreating} className="btn btn-primary w-full !py-3">
                  {isCreating ? 'Creating...' : 'Create New Game'}
                </button>
              </div>
            </section>

            <div className="flex items-center gap-3 text-xs uppercase tracking-[0.2em] text-[var(--faint)]">
              <div className="h-px flex-1 bg-[var(--border)]" /> or <div className="h-px flex-1 bg-[var(--border)]" />
            </div>

            <section className="panel p-5">
              <h2 className="eyebrow mb-4">Join a table</h2>
              <label className="label">Game Code</label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  type="text"
                  value={gameCode}
                  onChange={(e) => setGameCode(e.target.value)}
                  className="field font-mono tracking-wider"
                  placeholder="Enter game code"
                />
                <button onClick={handleJoinGame} className="btn btn-ghost sm:w-36">
                  Join Game
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
