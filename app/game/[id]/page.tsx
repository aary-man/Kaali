'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { GameState, Card, Rank, Suit } from '@/lib/game/types';
import { getMinimumBid, cardPoints, TRICK_END_DELAY_MS } from '@/lib/game/rules';

export default function GamePage() {
  const params = useParams();
  const gameId = params.id as string;
  
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [bidAmount, setBidAmount] = useState<number>(0);
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [trumpSuit, setTrumpSuit] = useState<string>('');
  const [partnerSelections, setPartnerSelections] = useState<
    Array<{ rank: Rank | ''; suit: Suit | '' }>
  >([
    { rank: '', suit: '' },
    { rank: '', suit: '' },
  ]);
  const [testMode, setTestMode] = useState(false);
  const [joinUsername, setJoinUsername] = useState('');
  const [joiningSeatId, setJoiningSeatId] = useState<string | null>(null);
  // Offset between server and local clocks, and a ticking "now" for the trick-end countdown.
  const [clockOffset, setClockOffset] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const storedPlayerId = localStorage.getItem('playerId');
    if (storedPlayerId) {
      setPlayerId(storedPlayerId);
    }
    const storedUsername = localStorage.getItem('username');
    if (storedUsername) {
      setJoinUsername(storedUsername);
    }

    // Fetch game state
    fetchGameState();

    // Set up real-time subscription (simplified - in production use Supabase Realtime)
    const interval = setInterval(fetchGameState, 2000);
    return () => clearInterval(interval);
  }, [gameId]);

// Don't auto-assign playerId so users can choose a seat (join view when not in game)

  useEffect(() => {
    if (gameState?.phase === 'choose_trump_and_partners') {
      setTrumpSuit('');
      setPartnerSelections([
        { rank: '', suit: '' },
        { rank: '', suit: '' },
      ]);
    }
  }, [gameState?.phase]);

  const fetchGameState = async () => {
    try {
      const res = await fetch(`/api/games?id=${gameId}`);
      const data = await res.json();
      if (data.game) {
        setGameState(data.game.current_state);
        if (typeof data.serverTime === 'number') setClockOffset(data.serverTime - Date.now());
      }
    } catch (error) {
      console.error('Error fetching game state:', error);
    }
  };

  const sendAction = async (action: string, actionData: any) => {
    if (!playerId) {
      alert('Player ID not found. Please refresh the page.');
      return;
    }
    if (!gameId || gameId === 'undefined') {
      alert('Invalid game. Please create or join a game from the home page.');
      return;
    }

    try {
      const res = await fetch(`/api/games/${gameId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, playerId, ...actionData }),
      });

      const rawText = await res.text();
      let data: { gameState?: unknown; serverTime?: number; error?: string; details?: string } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        alert(`Server error (${res.status}): ${rawText?.slice(0, 150) || 'Empty response'}`);
        return;
      }

      if (res.ok && data.gameState) {
        setGameState(data.gameState as GameState);
        if (typeof data.serverTime === 'number') setClockOffset(data.serverTime - Date.now());
        return;
      }

      // Error path: show real message and raw response (log so we can debug)
      console.error('[sendAction] FAILED status:', res.status, 'raw response:', rawText?.slice(0, 500));
      const errorMsg = typeof data.error === 'string' && data.error ? data.error : `Request failed (${res.status})`;
      const details = typeof data.details === 'string' && data.details ? data.details : rawText?.slice(0, 200) || '';
      alert(details ? `${errorMsg}\n\nResponse: ${details}` : errorMsg);
    } catch (error) {
      console.error('Error sending action:', error);
      alert(`Failed to send action: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  };

  const handleJoinSeat = async (seatId: string) => {
    const username = joinUsername.trim() || undefined;
    if (!username) {
      alert('Please enter your name first.');
      return;
    }
    if (!gameId || gameId === 'undefined') {
      alert('Invalid game.');
      return;
    }
    setJoiningSeatId(seatId);
    try {
      const res = await fetch(`/api/games/${gameId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, seatId }),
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
      setPlayerId(data.playerId);
      setJoiningSeatId(null);
      await fetchGameState();
    } catch (error) {
      alert(`Failed to join: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setJoiningSeatId(null);
    }
  };

  const isInGame = !!playerId && gameState?.players.includes(playerId);
  const showJoinView =
    !!gameState &&
    gameState.phase === 'lobby' &&
    (!playerId || !gameState.players.includes(playerId));

  if (!gameState) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-[var(--muted)]">
        <div className="spinner" />
        <div className="text-sm">Loading game...</div>
      </div>
    );
  }

  if (showJoinView) {
    const openSeatIdsJoin = gameState.openSeatIds ?? [];
    return (
      <div className="min-h-dvh overflow-y-auto overflow-x-hidden p-4 scrollbar-dark sm:p-8">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="panel fade-in p-5 sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-semibold">Join this game</h1>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  Enter your name and click an open seat at the table to sit there.
                </p>
              </div>
              <Link href="/" className="btn btn-ghost !px-3 !py-1.5 text-xs">
                ← Back to home
              </Link>
            </div>
            <label className="label">Your name</label>
            <input
              type="text"
              value={joinUsername}
              onChange={(e) => setJoinUsername(e.target.value)}
              placeholder="Enter your name"
              className="field"
            />
          </div>
          <section className="panel p-3 sm:p-5">
            <h2 className="eyebrow mb-3 text-center">Table — click a seat to join</h2>
            <div className="rail relative mx-auto w-full max-w-[940px] p-[10px] sm:p-[16px] aspect-[1/1] sm:aspect-[1.5/1] md:aspect-[2.2/1]">
              <div className="felt h-full w-full">
                {gameState.players.map((pid, idx) => {
                  const n = gameState.players.length;
                  const angle = (-90 + (360 / n) * idx) * (Math.PI / 180);
                  const radiusX = 44;
                  const radiusY = 38;
                  const x = 50 + radiusX * Math.cos(angle);
                  const y = 50 + radiusY * Math.sin(angle);
                  const isOpen = openSeatIdsJoin.includes(pid);
                  const isClaiming = joiningSeatId === pid;
                  return (
                    <div
                      key={pid}
                      role="button"
                      tabIndex={0}
                      onClick={() => isOpen && handleJoinSeat(pid)}
                      onKeyDown={(e) => isOpen && (e.key === 'Enter' || e.key === ' ') && handleJoinSeat(pid)}
                      className={`seat z-10 ${isOpen ? 'seat-open' : ''} ${isClaiming ? 'animate-pulse opacity-80' : ''}`}
                      style={{ left: `${x}%`, top: `${y}%` }}
                    >
                      <div className={`avatar ${isOpen ? 'avatar-open' : ''}`}>
                        {isOpen ? '+' : (gameState.playerNames?.[pid] ?? `S${idx + 1}`).trim()[0]?.toUpperCase()}
                      </div>
                      <div className="min-w-0 leading-tight">
                        <div className="truncate text-[12px] font-semibold sm:text-[13px]">
                          {isOpen ? (isClaiming ? 'Joining…' : 'Click to join') : gameState.playerNames?.[pid] ?? `Seat ${idx + 1}`}
                        </div>
                        <div className="seat-sub truncate text-[10px] text-[var(--muted)] sm:text-[11px]">
                          {isOpen ? 'Open seat' : 'Taken'}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (!playerId) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-[var(--muted)]">
        <div className="spinner" />
        <div className="text-sm">Loading game...</div>
      </div>
    );
  }

  const myHand = gameState.hands[playerId] || [];
  // Trick-end hold: keep the completed trick (incl. the last card) visible for a few seconds.
  const heldTrick = gameState.tricks[gameState.tricks.length - 1];
  const holdRemainingMs =
    heldTrick?.completedAt && heldTrick.winnerId && heldTrick.plays.length === gameState.players.length
      ? heldTrick.completedAt + TRICK_END_DELAY_MS - (nowMs + clockOffset)
      : 0;
  const holdActive = holdRemainingMs > 0;
  const holdSeconds = Math.max(1, Math.ceil(holdRemainingMs / 1000));
  const isMyTurn = gameState.currentPlayerId === playerId && !holdActive;
  const isHost = gameState.hostId === playerId;
  const amRevealedPartner = gameState.partnerPlayerIds.includes(playerId);
  const openSeatIds = gameState.openSeatIds ?? [];
  const joinedCount = gameState.maxPlayers - openSeatIds.length;
  const minBid = gameState.minimumBid ?? getMinimumBid(gameState.numDecks);
  const currentHighBid = gameState.bids
    .filter((b) => !b.passed)
    .sort((a, b) => b.amount - a.amount)[0]?.amount || null;
  const requiredPartners = gameState.numDecks === 1 ? 1 : 2;
  const rankOptions: Rank[] = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
  const suitOptions: Suit[] = ['♠', '♥', '♦', '♣'];
  const selectedPartnerCards = partnerSelections
    .slice(0, requiredPartners)
    .filter((p) => p.rank && p.suit)
    .map((p) => ({ rank: p.rank as Rank, suit: p.suit as Suit }));
  const selectedPartnerKeys = selectedPartnerCards.map((p) => `${p.rank}-${p.suit}`);
  const partnerSelectionValid =
    selectedPartnerCards.length === requiredPartners &&
    new Set(selectedPartnerKeys).size === selectedPartnerKeys.length;
  const rankOrderAscending: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const suitOrder: Suit[] = ['♣', '♦', '♥', '♠'];
  const sortCardsForDisplay = (cards: Card[]) =>
    [...cards].sort((a, b) => {
      const suitCmp = suitOrder.indexOf(a.suit) - suitOrder.indexOf(b.suit);
      if (suitCmp !== 0) return suitCmp;
      return rankOrderAscending.indexOf(a.rank) - rankOrderAscending.indexOf(b.rank);
    });
  const sortedMyHand = sortCardsForDisplay(myHand);
  const groupedMyHand = suitOrder
    .map((suit) => ({
      suit,
      cards: sortedMyHand.filter((c) => c.suit === suit),
    }))
    .filter((group) => group.cards.length > 0);
  const amSelectedPartner = gameState.partnerCards.some((partnerCard) =>
    sortedMyHand.some(
      (handCard) => handCard.rank === partnerCard.rank && handCard.suit === partnerCard.suit
    )
  );

  const shortId = (pid: string) => pid.slice(-4);
  const displayName = (pid: string) => gameState.playerNames?.[pid] || `Player ${shortId(pid)}`;
  const currentTrick = gameState.tricks[gameState.tricks.length - 1];
  const trickInProgress =
    currentTrick && currentTrick.plays.length < gameState.players.length ? currentTrick : null;
  const lastCompletedTrick = [...gameState.tricks].reverse().find((t) => !!t.winnerId);
  const trickJustEnded =
    !!currentTrick && !!currentTrick.winnerId && currentTrick.plays.length === gameState.players.length;
  const otherPlayers = gameState.players.filter((pid) => pid !== playerId);
  const showActionPanel =
    gameState.phase === 'lobby' ||
    gameState.phase === 'bidding' ||
    (gameState.phase === 'choose_trump_and_partners' && gameState.bidderId === playerId) ||
    (gameState.phase === 'scoring' && gameState.bidderId === playerId) ||
    (gameState.phase === 'finished' && isHost && !holdActive);

  const phaseLabels: Record<string, string> = {
    lobby: 'Lobby',
    dealing: 'Dealing',
    bidding: 'Bidding',
    choose_trump_and_partners: 'Choosing trump',
    playing: 'Playing',
    scoring: 'Scoring',
    finished: 'Hand over',
  };
  const isRedSuit = (s: string) => s === '♥' || s === '♦';
  const initial = (pid: string) => (displayName(pid).trim()[0] ?? '?').toUpperCase();

  const renderCard = (card: Card, clickable: boolean = false, compact = false) => {
    let isPlayable = true;
    if (clickable && isMyTurn && gameState.phase === 'playing') {
      const leadingSuit = trickInProgress?.plays[0]?.card.suit || null;
      if (leadingSuit) {
        const hasLeadingSuit = sortedMyHand.some((c) => c.suit === leadingSuit);
        if (hasLeadingSuit) isPlayable = card.suit === leadingSuit;
      }
    }

    return (
      <div
        key={card.id}
        className={`pcard ${isRedSuit(card.suit) ? 'pcard-red' : ''} ${compact ? 'pcard-sm pcard-pop' : ''} ${
          clickable && isMyTurn && isPlayable
            ? 'pcard-playable'
            : clickable && isMyTurn && !isPlayable
            ? 'pcard-blocked'
            : ''
        } ${selectedCard === card.id ? 'pcard-selected' : ''}`}
        onClick={() => clickable && isMyTurn && isPlayable && setSelectedCard(card.id)}
      >
        <div className="corner tl">
          <span>{card.rank}</span>
          <span>{card.suit}</span>
        </div>
        <div className="pip">{card.suit}</div>
        <div className="corner br">
          <span>{card.rank}</span>
          <span>{card.suit}</span>
        </div>
      </div>
    );
  };

  const gameCodeDisplay = gameState.gameCode ?? gameId;

  return (
    <div className="min-h-dvh overflow-y-auto overflow-x-hidden p-2 scrollbar-dark lg:p-4">
      <div className="mx-auto max-w-[1400px]">
        {/* Top bar */}
        <header className="panel mb-3 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link href="/" className="font-display text-xl font-semibold tracking-tight">
              Kaali ki Raani
            </Link>
            <span className="hidden h-6 w-px bg-[var(--border-strong)] sm:block" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="chip font-mono tracking-wider">Code · {gameCodeDisplay}</span>
              <span className="chip">Hand {gameState.handNumber ?? 1}</span>
              <span className="chip chip-green">{phaseLabels[gameState.phase] ?? gameState.phase}</span>
              {gameState.trumpSuit && (
                <span className="chip chip-gold">
                  Trump <b className={isRedSuit(gameState.trumpSuit) ? 'text-[#fca5a5]' : ''}>{gameState.trumpSuit}</b>
                </span>
              )}
              {gameState.winningBid && <span className="chip chip-gold">Bid {gameState.winningBid.amount}</span>}
              <span className="chip hidden md:inline-flex">
                {gameState.maxPlayers} players · {gameState.turnTimeSeconds}s turn · min {gameState.minimumBid}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {testMode && (
              <select
                value={playerId || ''}
                onChange={(e) => {
                  setPlayerId(e.target.value);
                  localStorage.setItem('playerId', e.target.value);
                }}
                className="field !w-auto !py-1.5 text-sm"
              >
                {gameState.players.map((pid) => (
                  <option key={pid} value={pid}>
                    {displayName(pid)}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={() => setTestMode(!testMode)}
              className={`btn !px-3 !py-1.5 text-xs ${testMode ? 'btn-primary' : 'btn-ghost'}`}
            >
              {testMode ? 'Test Mode ON' : 'Test Mode OFF'}
            </button>
            <Link href="/history" className="btn btn-ghost !px-3 !py-1.5 text-xs">
              Dashboard
            </Link>
          </div>
        </header>

        <div className="grid gap-3 lg:grid-cols-[1fr_300px] lg:items-start">
          <div className="flex min-w-0 flex-col gap-3">
            {(amSelectedPartner && !amRevealedPartner) || amRevealedPartner ? (
              <div className="flex flex-wrap gap-2">
                {amSelectedPartner && !amRevealedPartner && (
                  <span className="chip">🤫 You are a partner (hidden until you play the called card)</span>
                )}
                {amRevealedPartner && <span className="chip chip-gold">★ You are a revealed partner</span>}
              </div>
            ) : null}

            {gameState.phase === 'finished' && !holdActive && gameState.scores && gameState.bidderId && (
              <div className="panel fade-in p-4 lg:p-6">
                <h2 className="font-display mb-4 text-center text-2xl font-semibold">Hand results</h2>
                {(() => {
                  const bidderId = gameState.bidderId;
                  const teamIds = [bidderId, ...(gameState.partnerPlayerIds ?? []).filter((p) => p !== bidderId)];
                  const teamWon = (gameState.scores[bidderId] ?? 0) > 0;
                  const bidAmount = gameState.winningBid?.amount ?? 0;
                  const teamTrickPoints = teamIds.reduce((sum, pid) => sum + (gameState.pointsWonByPlayer?.[pid] ?? 0), 0);
                  const roleOf = (pid: string) =>
                    pid === bidderId ? 'Bidder' : teamIds.includes(pid) ? 'Partner' : 'Opponent';
                  const rows = [
                    ...teamIds,
                    ...gameState.players.filter((pid) => !teamIds.includes(pid)),
                  ];
                  return (
                    <>
                      <div
                        className={`mb-2 rounded-xl border px-4 py-3 text-center text-lg font-semibold ${
                          teamWon
                            ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                            : 'border-red-400/30 bg-red-500/15 text-red-200'
                        }`}
                      >
                        {teamWon ? 'The bidder team won!' : 'The bidder team lost.'}
                      </div>
                      <p className="mb-4 text-center text-sm text-[var(--muted)]">
                        Bid {bidAmount} · Bidder team took {teamTrickPoints} points
                      </p>
                      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-black/25 p-3">
                        <div className="min-w-[460px] space-y-2">
                          <div className="grid grid-cols-[1.6fr_1fr_1fr_1fr_1fr] gap-2 border-b border-[var(--border)] pb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                            <span>Player</span>
                            <span>Role</span>
                            <span className="text-right">Trick pts</span>
                            <span className="text-right">This hand</span>
                            <span className="text-right">Total</span>
                          </div>
                          {rows.map((pid) => {
                            const delta = gameState.scores?.[pid] ?? 0;
                            const total = gameState.runningScores?.[pid] ?? 0;
                            const role = roleOf(pid);
                            return (
                              <div key={pid} className="grid grid-cols-[1.6fr_1fr_1fr_1fr_1fr] items-center gap-2 text-sm">
                                <span className="truncate font-medium">
                                  {displayName(pid)}
                                  {pid === playerId ? ' (You)' : ''}
                                </span>
                                <span className={role === 'Opponent' ? 'text-[var(--muted)]' : 'text-[var(--gold-soft)]'}>{role}</span>
                                <span className="text-right text-[var(--muted)]">{gameState.pointsWonByPlayer?.[pid] ?? 0}</span>
                                <span className={`text-right font-semibold ${delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-red-400' : 'text-[var(--muted)]'}`}>
                                  {delta > 0 ? '+' : ''}{delta}
                                </span>
                                <span className="text-right tabular-nums">{total}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            {gameState.trumpSuit && gameState.partnerCards?.length > 0 && (
              <div className="fade-in flex flex-wrap items-center justify-center gap-x-5 gap-y-2 rounded-2xl border border-[rgba(255,255,255,0.35)] bg-gradient-to-r from-[rgba(255,255,255,0.14)] to-[rgba(255,255,255,0.05)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="eyebrow !text-[var(--gold-soft)]">Trump</span>
                  <span className={`text-3xl leading-none ${isRedSuit(gameState.trumpSuit) ? 'text-[#fca5a5]' : 'text-white'}`}>
                    {gameState.trumpSuit}
                  </span>
                </div>
                <span className="hidden h-6 w-px bg-[rgba(255,255,255,0.3)] sm:block" />
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <span className="eyebrow !text-[var(--gold-soft)]">
                    Partner card{gameState.partnerCards.length > 1 ? 's' : ''}
                  </span>
                  {gameState.partnerCards.map((pc, i) => (
                    <span
                      key={`${pc.rank}-${pc.suit}-${i}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-base font-bold shadow"
                      style={{ color: isRedSuit(pc.suit) ? '#d6283b' : '#15181a' }}
                    >
                      {pc.rank}
                      {pc.suit}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {gameState.bidderId && gameState.winningBid && gameState.phase !== 'bidding' && gameState.phase !== 'lobby' && gameState.phase !== 'choose_trump_and_partners' && (() => {
              // Running tally of trick points won by the bidder, plus any revealed partners
              // (a partner's earlier tricks count as soon as they are revealed).
              const bidderId = gameState.bidderId;
              const partnerIds = (gameState.partnerPlayerIds ?? []).filter((p) => p !== bidderId);
              const pointsFor = (pid: string) =>
                gameState.tricks.reduce((sum, t) => (t.winnerId === pid ? sum + (t.points ?? 0) : sum), 0);
              const bidderPts = pointsFor(bidderId);
              const partnerPts = partnerIds.reduce((sum, pid) => sum + pointsFor(pid), 0);
              const total = bidderPts + partnerPts;
              const bidAmount = gameState.winningBid.amount;
              const pct = Math.min(100, Math.round((total / Math.max(1, bidAmount)) * 100));
              return (
                <div className="panel px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="eyebrow">Bidder team points</span>
                    <span className={`text-xl font-bold tabular-nums ${total >= bidAmount ? 'text-emerald-400' : ''}`}>
                      {total} <span className="text-sm font-medium text-[var(--muted)]">/ {bidAmount} bid</span>
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${total >= bidAmount ? 'bg-emerald-400' : 'bg-[var(--gold)]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-2 text-xs text-[var(--muted)]">
                    {displayName(bidderId)} (bidder): {bidderPts}
                    {partnerIds.map((pid) => (
                      <span key={pid}> · {displayName(pid)} (partner): {pointsFor(pid)}</span>
                    ))}
                    {partnerIds.length === 0 && <span> · Partner not revealed yet</span>}
                  </div>
                </div>
              );
            })()}

            {trickJustEnded && currentTrick?.winnerId && (
              <div className="chip chip-gold fade-in !justify-center !rounded-xl !px-4 !py-2 !text-sm">
                Trick ended: {displayName(currentTrick.winnerId)} won {currentTrick.points ?? 0} points.
                {holdActive && <span className="ml-2 opacity-70">Next trick in {holdSeconds}s…</span>}
              </div>
            )}

            <section className="panel p-3 sm:p-5">
              <div className="rail relative mx-auto w-full max-w-[980px] p-[10px] sm:p-[16px] aspect-[1/1] sm:aspect-[1.5/1] md:aspect-[2.2/1]">
                <div className="felt h-full w-full">
                  {gameState.players.map((pid, idx) => {
                    const n = gameState.players.length;
                    const angle = (-90 + (360 / n) * idx) * (Math.PI / 180);
                    const radiusX = 44;
                    const radiusY = 38;
                    const x = 50 + radiusX * Math.cos(angle);
                    const y = 50 + radiusY * Math.sin(angle);
                    const isOpen = openSeatIds.includes(pid);
                    const isCurrent = gameState.currentPlayerId === pid;
                    const canClaim = isOpen && gameState.phase === 'lobby';
                    return (
                      <div
                        key={pid}
                        role={isOpen ? 'button' : undefined}
                        tabIndex={isOpen ? 0 : undefined}
                        onClick={canClaim ? () => sendAction('claim_seat', { seatId: pid }) : undefined}
                        onKeyDown={
                          canClaim
                            ? (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  sendAction('claim_seat', { seatId: pid });
                                }
                              }
                            : undefined
                        }
                        className={`seat z-10 ${isOpen ? 'seat-open' : ''} ${isCurrent ? 'seat-active' : ''}`}
                        style={{ left: `${x}%`, top: `${y}%` }}
                      >
                        <div className={`avatar ${isOpen ? 'avatar-open' : ''}`}>{isOpen ? '+' : initial(pid)}</div>
                        <div className="min-w-0 leading-tight">
                          <div className="truncate text-[12px] font-semibold sm:text-[13px]">
                            {isOpen ? 'Open seat' : displayName(pid)}
                            {!isOpen && pid === playerId ? ' (You)' : ''}
                          </div>
                          <div className="seat-sub truncate text-[10px] text-[var(--muted)] sm:text-[11px]">
                            {isOpen ? 'Click to sit' : `${gameState.hands[pid]?.length ?? 0} cards`}
                            {pid === gameState.hostId ? ' · Host' : ''}
                            {pid === gameState.bidderId ? ' · Bidder' : ''}
                            {gameState.partnerPlayerIds.includes(pid) ? ' · Partner' : ''}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Center: current trick */}
                  <div className="absolute left-1/2 top-1/2 z-0 flex w-[62%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2">
                    <div className="rounded-full bg-black/35 px-3 py-1 text-center text-[11px] text-emerald-100/90 backdrop-blur-sm">
                      {holdActive
                        ? `${displayName(currentTrick?.winnerId || '')} wins this trick (${currentTrick?.points ?? 0} pts)`
                        : lastCompletedTrick
                        ? `Last trick: ${displayName(lastCompletedTrick.winnerId || '')} won ${lastCompletedTrick.points ?? 0} pts`
                        : 'No completed tricks yet'}
                    </div>
                    <div className="flex min-h-[76px] flex-wrap items-center justify-center gap-2">
                      {(holdActive ? currentTrick : trickInProgress)?.plays?.length ? (
                        (holdActive ? currentTrick : trickInProgress)!.plays.map((play) => (
                          <div key={`${play.playerId}-${play.card.id}`} className="text-center">
                            {renderCard(play.card, false, true)}
                            <div className="mt-1 max-w-[60px] truncate text-[10px] text-emerald-50/90">
                              {displayName(play.playerId)}
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="text-xs text-emerald-100/50">No active trick yet</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Hand */}
            <section className={`panel p-3 sm:p-4 ${isMyTurn && gameState.phase === 'playing' ? 'ring-1 ring-[var(--gold)]/50' : ''}`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="eyebrow">{testMode ? `${displayName(playerId)} Hand` : 'Your Hand'}</h3>
                {gameState.phase === 'playing' && (
                  <span className={`chip ${isMyTurn ? 'chip-gold' : ''}`}>
                    {holdActive
                      ? `Next trick in ${holdSeconds}s`
                      : isMyTurn
                      ? 'Your Turn'
                      : `Waiting for ${gameState.currentPlayerId ? displayName(gameState.currentPlayerId) : '-'}`}
                  </span>
                )}
              </div>
              <div className="pb-2 pt-5">
                <div className="flex flex-wrap items-end justify-center gap-x-6 gap-y-5 px-1">
                  {groupedMyHand.map((group) => (
                    <div key={group.suit} className="flex flex-col items-start gap-2">
                      <span
                        className={`chip !px-2 !py-0.5 text-sm ${isRedSuit(group.suit) ? '!text-[#fca5a5]' : ''}`}
                      >
                        {group.suit}
                      </span>
                      <div className="flex items-center -space-x-5 sm:-space-x-4">
                        {group.cards.map((card) => renderCard(card, true))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {isMyTurn && gameState.phase === 'playing' && (
                <div className="mt-2">
                  <button
                    onClick={() => {
                      const leadingSuit = trickInProgress?.plays[0]?.card.suit || null;
                      const hasLeadingSuit = leadingSuit ? sortedMyHand.some((c) => c.suit === leadingSuit) : false;
                      const playableCards = leadingSuit && hasLeadingSuit ? sortedMyHand.filter((c) => c.suit === leadingSuit) : sortedMyHand;
                      if (selectedCard && playableCards.some((c) => c.id === selectedCard)) {
                        sendAction('play_card', { cardId: selectedCard });
                        setSelectedCard(null);
                      }
                    }}
                    disabled={!selectedCard}
                    className="btn btn-primary w-full sm:w-auto"
                  >
                    Play Selected Card
                  </button>
                </div>
              )}
            </section>

            {showActionPanel && (
              <section className="panel fade-in p-4 sm:p-5">
                {gameState.phase === 'lobby' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-semibold">Lobby</h2>
                      <span className="chip chip-green">Joined {joinedCount}/{gameState.maxPlayers}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[var(--emerald)] transition-all"
                        style={{ width: `${(joinedCount / Math.max(1, gameState.maxPlayers)) * 100}%` }}
                      />
                    </div>
                    {isHost ? (
                      <button
                        onClick={() => sendAction('start_game', {})}
                        disabled={openSeatIds.length > 0}
                        className="btn btn-primary w-full sm:w-auto"
                      >
                        Start Game
                      </button>
                    ) : (
                      <p className="text-sm text-[var(--muted)]">Waiting for host to start.</p>
                    )}
                  </div>
                )}

                {gameState.phase === 'bidding' && (
                  <div className="space-y-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-display text-lg font-semibold">Bidding</h2>
                      <span className="chip chip-gold">High bid: {currentHighBid ?? `None (min ${minBid})`}</span>
                    </div>
                    <p className="text-[var(--muted)]">
                      Turn: <span className="font-medium text-[var(--text)]">{gameState.currentPlayerId ? displayName(gameState.currentPlayerId) : '-'}</span>
                    </p>
                    {isMyTurn ? (
                      <div className="space-y-3">
                        <input
                          type="number"
                          value={bidAmount || ''}
                          onChange={(e) => setBidAmount(e.target.value === '' ? 0 : Number(e.target.value))}
                          min={currentHighBid ? currentHighBid + 5 : minBid}
                          step={5}
                          className="field text-base"
                          placeholder={`Min ${currentHighBid ? currentHighBid + 5 : minBid}`}
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => {
                              if (!bidAmount || bidAmount === 0) {
                                alert(`Please enter a bid amount. Minimum is ${currentHighBid ? currentHighBid + 5 : minBid}`);
                                return;
                              }
                              sendAction('bid', { amount: bidAmount });
                              setBidAmount(0);
                            }}
                            className="btn btn-primary flex-1"
                          >
                            Bid
                          </button>
                          <button onClick={() => sendAction('bid', { amount: null })} className="btn btn-ghost flex-1">
                            Pass
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[var(--muted)]">Waiting for your turn…</p>
                    )}
                  </div>
                )}

                {gameState.phase === 'choose_trump_and_partners' && gameState.bidderId === playerId && (
                  <div className="space-y-4 text-sm">
                    <h2 className="font-display text-lg font-semibold">Choose Trump &amp; Partner Card(s)</h2>
                    <div>
                      <label className="label">Trump suit</label>
                      <select value={trumpSuit} onChange={(e) => setTrumpSuit(e.target.value)} className="field">
                        <option value="">Select...</option>
                        <option value="♠">♠ Spades</option>
                        <option value="♥">♥ Hearts</option>
                        <option value="♦">♦ Diamonds</option>
                        <option value="♣">♣ Clubs</option>
                      </select>
                    </div>

                    {Array.from({ length: requiredPartners }).map((_, i) => (
                      <div key={i} className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="label">Partner {requiredPartners > 1 ? `${i + 1} ` : ''}suit</label>
                          <select
                            value={partnerSelections[i].suit}
                            onChange={(e) =>
                              setPartnerSelections((prev) =>
                                prev.map((p, idx) => (idx === i ? { ...p, suit: e.target.value as Suit | '' } : p))
                              )
                            }
                            className="field"
                          >
                            <option value="">Select suit</option>
                            {suitOptions.map((suit) => (
                              <option key={suit} value={suit}>
                                {suit}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="label">Partner {requiredPartners > 1 ? `${i + 1} ` : ''}card</label>
                          <select
                            value={partnerSelections[i].rank}
                            onChange={(e) =>
                              setPartnerSelections((prev) =>
                                prev.map((p, idx) => (idx === i ? { ...p, rank: e.target.value as Rank | '' } : p))
                              )
                            }
                            className="field"
                          >
                            <option value="">Select rank</option>
                            {rankOptions.map((rank) => (
                              <option key={rank} value={rank}>
                                {rank}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))}

                    <button
                      onClick={() =>
                        sendAction('set_trump_and_partners', {
                          trumpSuit,
                          partnerCards: selectedPartnerCards,
                        })
                      }
                      disabled={!trumpSuit || !partnerSelectionValid}
                      className="btn btn-primary w-full"
                    >
                      Confirm Trump &amp; Partners
                    </button>
                  </div>
                )}

                {gameState.phase === 'scoring' && gameState.bidderId === playerId && (
                  <button onClick={() => sendAction('calculate_scores', {})} className="btn btn-primary">
                    Calculate Scores
                  </button>
                )}

                {gameState.phase === 'finished' && isHost && (
                  <button onClick={() => sendAction('restart_game', {})} className="btn btn-primary">
                    Restart (New Hand)
                  </button>
                )}
              </section>
            )}

            {testMode && (
              <div className="chip !justify-center !rounded-xl !py-2">
                <strong>Test Mode:</strong> You can switch active player from header.
              </div>
            )}
          </div>

          <aside className="panel flex flex-col p-4 lg:sticky lg:top-4">
            <h2 className="eyebrow mb-3">Leaderboard</h2>
            <div className="space-y-2">
              {gameState.players.map((pid) => {
                // Score as of the end of the last completed hand. While the final trick is
                // still on display, hold back this hand's result.
                const afterHand = gameState.runningScores?.[pid] ?? 0;
                const totalPoints =
                  gameState.phase === 'finished' && holdActive ? afterHand - (gameState.scores?.[pid] ?? 0) : afterHand;
                const isMe = pid === playerId;
                return (
                  <div
                    key={pid}
                    className={`flex items-center gap-3 rounded-xl border p-2.5 ${
                      isMe ? 'border-[rgba(255,255,255,0.4)] bg-[rgba(255,255,255,0.07)]' : 'border-[var(--border)] bg-black/20'
                    }`}
                  >
                    <div className="avatar !h-8 !w-8 !text-[13px]">{initial(pid)}</div>
                    <div className="min-w-0 flex-1 truncate text-sm font-medium">
                      {displayName(pid)}
                      {isMe ? <span className="text-[var(--muted)]"> (You)</span> : ''}
                    </div>
                    <div className="text-right">
                      <div className="text-base font-bold tabular-nums leading-none">{totalPoints}</div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-[var(--faint)]">pts</div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 text-xs text-[var(--faint)]">Scores are current to the end of the last hand.</div>
          </aside>
        </div>
      </div>
    </div>
  );
}
