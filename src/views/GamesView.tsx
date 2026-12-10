import { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Award,
  Brain,
  Crown,
  Dices,
  Gamepad2,
  Hash,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import { OperationType, auth, db, formatRelativeTime, handleFirestoreError, toMillis } from '../lib/firebase';
import type { GameMatch, GameScore, Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface GamesViewProps {
  currentUser: Profile;
  friends: Profile[];
  scores: GameScore[];
  matches: GameMatch[];
}

type GameTab = 'tictactoe' | 'quiz' | 'word' | 'number' | 'daily';

interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

const DEFAULT_QUIZ_BANK: QuizQuestion[] = [
  {
    question: 'Which layer of Earth sits directly beneath the crust?',
    options: ['Outer Core', 'Mantle', 'Inner Core', 'Lithosphere Gap'],
    correctIndex: 1,
    explanation: 'The mantle lies directly beneath Earth’s crust and makes up ~84% of Earth’s volume.',
  },
  {
    question: 'In computing, what does HTTP stand for?',
    options: [
      'HyperText Transfer Protocol',
      'High Transmission Text Path',
      'Hyperlink Terminal Transport',
      'Host Transfer Tracking Protocol',
    ],
    correctIndex: 0,
    explanation: 'HTTP stands for HyperText Transfer Protocol.',
  },
  {
    question: 'Which planet rotates on its side at roughly a 98-degree tilt?',
    options: ['Neptune', 'Saturn', 'Uranus', 'Mars'],
    correctIndex: 2,
    explanation: 'Uranus has an extreme axial tilt of about 98 degrees.',
  },
  {
    question: 'What is the value of 2⁵ + 3²?',
    options: ['37', '41', '45', '39'],
    correctIndex: 1,
    explanation: '2⁵ = 32 and 3² = 9, so 32 + 9 = 41.',
  },
  {
    question: 'Which musical interval spans eight diatonic scale notes?',
    options: ['Fifth', 'Seventh', 'Octave', 'Major Sixth'],
    correctIndex: 2,
    explanation: 'An octave spans eight notes of a diatonic scale.',
  },
];

const WORD_PUZZLES = [
  { word: 'ORBIT', hint: 'Path followed by a celestial body or electron' },
  { word: 'PRISM', hint: 'Refracts white light into a spectrum' },
  { word: 'SPARK', hint: 'Tiny flash of electric energy' },
  { word: 'VAULT', hint: 'Secured private room for treasures' },
  { word: 'PULSE', hint: 'Rhythmic beat of energy or light' },
  { word: 'NEXUS', hint: 'Central point linking everything together' },
  { word: 'LUCID', hint: 'Clear, bright, and easy to understand' },
];

function getWeekKey(): string {
  const now = new Date();
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const pastDays = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);
  const week = Math.ceil((pastDays + startOfYear.getUTCDay() + 1) / 7);
  return `${now.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function checkBoardWinner(board: string[]): 'X' | 'O' | 'draw' | null {
  const lines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ];
  for (const [a, b, c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a] as 'X' | 'O';
    }
  }
  if (board.every((cell) => cell !== '')) return 'draw';
  return null;
}

function scrambleWord(word: string, seed: number): string {
  const arr = word.split('');
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = (seed + i * 7) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  const out = arr.join('');
  return out === word ? arr.reverse().join('') : out;
}

export function GamesView({ currentUser, friends, scores, matches }: GamesViewProps) {
  const [gameTab, setGameTab] = useState<GameTab>('tictactoe');
  const [statusMsg, setStatusMsg] = useState('');

  // Solo Tic-Tac-Toe state
  const [soloBoard, setSoloBoard] = useState<string[]>(Array(9).fill(''));
  const [soloWinner, setSoloWinner] = useState<'X' | 'O' | 'draw' | null>(null);
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);

  // Quiz state
  const [quizTopic, setQuizTopic] = useState('');
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>(DEFAULT_QUIZ_BANK);
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizCorrect, setQuizCorrect] = useState(0);
  const [quizSelected, setQuizSelected] = useState<number | null>(null);
  const [quizFinished, setQuizFinished] = useState(false);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);

  // Word challenge state
  const [wordSeed, setWordSeed] = useState(() => Math.floor(Math.random() * WORD_PUZZLES.length));
  const [wordGuess, setWordGuess] = useState('');
  const [wordAttempts, setWordAttempts] = useState<string[]>([]);
  const [wordSolved, setWordSolved] = useState(false);

  // Number guessing state
  const [secretNum, setSecretNum] = useState(() => Math.floor(Math.random() * 100) + 1);
  const [numInput, setNumInput] = useState('');
  const [numHints, setNumHints] = useState<string[]>([]);
  const [numSolved, setNumSolved] = useState(false);

  // Daily challenge state
  const todayKey = new Date().toISOString().slice(0, 10);
  const dailyPuzzle = useMemo(() => {
    const hash = todayKey.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return WORD_PUZZLES[hash % WORD_PUZZLES.length];
  }, [todayKey]);
  const [dailyGuess, setDailyGuess] = useState('');
  const [dailyResult, setDailyResult] = useState<'idle' | 'won' | 'miss'>('idle');

  const weekKey = getWeekKey();

  const recordScore = async (
    gameType: GameScore['gameType'],
    score: number,
    details: string,
  ) => {
    try {
      await addDoc(collection(db, 'game_scores'), {
        uid: currentUser.uid,
        displayName: currentUser.displayName,
        username: currentUser.username,
        gameType,
        score: Math.max(0, Math.min(10000, Math.round(score))),
        weekKey,
        details: details.slice(0, 160),
        createdAt: serverTimestamp(),
      });
      setStatusMsg(`+${Math.round(score)} pts recorded to the circle leaderboard!`);
      setTimeout(() => setStatusMsg(''), 3000);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'game_scores');
    }
  };

  // --- Solo Tic-Tac-Toe ---
  const handleSoloMove = (idx: number) => {
    if (soloBoard[idx] || soloWinner) return;
    const next = [...soloBoard];
    next[idx] = 'X';
    const res1 = checkBoardWinner(next);
    if (res1) {
      setSoloBoard(next);
      setSoloWinner(res1);
      if (res1 === 'X') void recordScore('tictactoe', 100, 'Beat MA² Bot in Tic-Tac-Toe');
      if (res1 === 'draw') void recordScore('tictactoe', 35, 'Draw vs MA² Bot');
      return;
    }

    // Smart bot move: win, block, center, or random
    const empty = next.map((v, i) => (v === '' ? i : -1)).filter((i) => i !== -1);
    let botIdx = empty[0];
    for (const candidate of empty) {
      const test = [...next];
      test[candidate] = 'O';
      if (checkBoardWinner(test) === 'O') {
        botIdx = candidate;
        break;
      }
    }
    if (botIdx === empty[0]) {
      for (const candidate of empty) {
        const test = [...next];
        test[candidate] = 'X';
        if (checkBoardWinner(test) === 'X') {
          botIdx = candidate;
          break;
        }
      }
      if (botIdx === empty[0] && next[4] === '') {
        botIdx = 4;
      }
    }
    next[botIdx] = 'O';
    const res2 = checkBoardWinner(next);
    setSoloBoard(next);
    setSoloWinner(res2);
    if (res2 === 'draw') void recordScore('tictactoe', 35, 'Draw vs MA² Bot');
  };

  // --- Multiplayer Tic-Tac-Toe ---
  const activeMatch = useMemo(
    () => matches.find((m) => m.id === activeMatchId) || matches[0] || null,
    [matches, activeMatchId],
  );

  const createMultiplayerMatch = async () => {
    try {
      const ref = await addDoc(collection(db, 'game_matches'), {
        gameType: 'tictactoe',
        hostUid: currentUser.uid,
        hostName: currentUser.displayName,
        guestUid: '',
        guestName: '',
        board: Array(9).fill(''),
        turnUid: currentUser.uid,
        status: 'open',
        winnerUid: '',
        isDraw: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveMatchId(ref.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'game_matches');
    }
  };

  const joinMultiplayerMatch = async (match: GameMatch) => {
    if (match.hostUid === currentUser.uid || match.guestUid) return;
    try {
      await updateDoc(doc(db, 'game_matches', match.id), {
        guestUid: currentUser.uid,
        guestName: currentUser.displayName,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      setActiveMatchId(match.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `game_matches/${match.id}`);
    }
  };

  const playMatchCell = async (match: GameMatch, idx: number) => {
    if (match.status !== 'active' || match.turnUid !== currentUser.uid || match.board[idx]) return;
    const symbol = match.hostUid === currentUser.uid ? 'X' : 'O';
    const nextBoard = [...match.board];
    nextBoard[idx] = symbol;
    const outcome = checkBoardWinner(nextBoard);
    const nextTurn = match.hostUid === currentUser.uid ? match.guestUid : match.hostUid;

    try {
      await updateDoc(doc(db, 'game_matches', match.id), {
        board: nextBoard,
        turnUid: outcome ? match.turnUid : nextTurn,
        status: outcome ? 'finished' : 'active',
        winnerUid: outcome === 'X' ? match.hostUid : outcome === 'O' ? match.guestUid : '',
        isDraw: outcome === 'draw',
        updatedAt: serverTimestamp(),
      });
      if (outcome && outcome !== 'draw') {
        void recordScore('tictactoe', 150, `Won multiplayer match vs ${match.hostUid === currentUser.uid ? match.guestName : match.hostName}`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `game_matches/${match.id}`);
    }
  };

  // --- AI Quiz Generator ---
  const handleGenerateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quizTopic.trim() || !auth.currentUser) return;
    setGeneratingQuiz(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: 'quiz',
          prompt: quizTopic.trim(),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        quiz?: { questions?: QuizQuestion[] };
      };
      if (!res.ok) throw new Error(data.error || 'Could not generate quiz.');
      if (data.quiz?.questions && data.quiz.questions.length > 0) {
        setQuizQuestions(data.quiz.questions);
        setQuizIdx(0);
        setQuizCorrect(0);
        setQuizSelected(null);
        setQuizFinished(false);
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Quiz generation unavailable.');
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const answerQuiz = (optIdx: number) => {
    if (quizSelected !== null || quizFinished) return;
    setQuizSelected(optIdx);
    const currentQ = quizQuestions[quizIdx];
    const isCorrect = optIdx === currentQ.correctIndex;
    const nextCorrect = isCorrect ? quizCorrect + 1 : quizCorrect;
    if (isCorrect) setQuizCorrect(nextCorrect);

    window.setTimeout(() => {
      if (quizIdx + 1 >= quizQuestions.length) {
        setQuizFinished(true);
        const pts = nextCorrect * 40;
        if (pts > 0) {
          void recordScore(
            'quiz',
            pts,
            `Quiz Battle: ${nextCorrect}/${quizQuestions.length} correct`,
          );
        }
      } else {
        setQuizIdx((v) => v + 1);
        setQuizSelected(null);
      }
    }, 900);
  };

  // --- Word Challenge ---
  const currentWordItem = WORD_PUZZLES[wordSeed % WORD_PUZZLES.length];
  const scrambledWord = useMemo(
    () => scrambleWord(currentWordItem.word, wordSeed + 3),
    [currentWordItem.word, wordSeed],
  );

  const submitWordGuess = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = wordGuess.trim().toUpperCase();
    if (!clean || wordSolved) return;
    setWordAttempts((prev) => [...prev, clean]);
    setWordGuess('');
    if (clean === currentWordItem.word) {
      setWordSolved(true);
      const pts = Math.max(40, 140 - wordAttempts.length * 20);
      void recordScore('word', pts, `Solved word ${currentWordItem.word}`);
    }
  };

  // --- Number Guessing ---
  const submitNumberGuess = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(numInput);
    if (!Number.isFinite(n) || n < 1 || n > 100 || numSolved) return;
    setNumInput('');
    if (n === secretNum) {
      setNumSolved(true);
      const attempts = numHints.length + 1;
      const pts = Math.max(30, 160 - attempts * 15);
      setNumHints((prev) => [`${n} — Exact match in ${attempts} tries!`, ...prev]);
      void recordScore('number', pts, `Guessed ${secretNum} in ${attempts} tries`);
    } else if (n < secretNum) {
      setNumHints((prev) => [`${n} is too LOW`, ...prev]);
    } else {
      setNumHints((prev) => [`${n} is too HIGH`, ...prev]);
    }
  };

  // --- Weekly Leaderboard ---
  const weeklyLeaderboard = useMemo(() => {
    const totals = new Map<
      string,
      { uid: string; displayName: string; username: string; points: number; games: number }
    >();
    for (const s of scores) {
      if (s.weekKey !== weekKey) continue;
      const existing = totals.get(s.uid) || {
        uid: s.uid,
        displayName: s.displayName,
        username: s.username,
        points: 0,
        games: 0,
      };
      existing.points += s.score;
      existing.games += 1;
      totals.set(s.uid, existing);
    }
    return Array.from(totals.values()).sort((a, b) => b.points - a.points);
  }, [scores, weekKey]);

  const recentScores = useMemo(
    () => [...scores].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)).slice(0, 8),
    [scores],
  );

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="ma2-glass rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              MA² Gaming Zone
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Mini-games, live multiplayer matches, AI quizzes &amp; weekly leaderboard ({weekKey})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10">
          {(
            [
              { id: 'tictactoe', label: 'Tic-Tac-Toe', icon: Users },
              { id: 'quiz', label: 'Quiz Battle', icon: Brain },
              { id: 'word', label: 'Word Scramble', icon: Sparkles },
              { id: 'number', label: 'Number Hunt', icon: Hash },
              { id: 'daily', label: 'Daily Challenge', icon: Dices },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setGameTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  gameTab === t.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <Trophy className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Game Stage */}
        <div className="lg:col-span-8 space-y-6">
          {gameTab === 'tictactoe' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Solo vs Bot */}
              <section className="ma2-glass rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Quick Match vs Bot
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Win +100 pts · Draw +35 pts
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSoloBoard(Array(9).fill(''));
                      setSoloWinner(null);
                    }}
                    className="p-2 rounded-lg border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
                    aria-label="Reset board"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5 max-w-[260px] mx-auto">
                  {soloBoard.map((cell, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleSoloMove(i)}
                      className={`aspect-square rounded-2xl border text-2xl font-display font-bold flex items-center justify-center transition-all ${
                        cell === 'X'
                          ? 'bg-blue-600/20 border-blue-500/50 text-blue-600 dark:text-blue-300'
                          : cell === 'O'
                            ? 'bg-violet-600/20 border-violet-500/50 text-violet-600 dark:text-violet-300'
                            : 'bg-slate-100/70 dark:bg-white/5 border-slate-200 dark:border-white/10 hover:border-blue-500/40'
                      }`}
                    >
                      {cell}
                    </button>
                  ))}
                </div>

                {soloWinner && (
                  <p className="text-center text-sm font-semibold text-blue-600 dark:text-blue-300">
                    {soloWinner === 'X'
                      ? 'You won!'
                      : soloWinner === 'O'
                        ? 'Bot won this round.'
                        : 'Draw round!'}
                  </p>
                )}
              </section>

              {/* Real-Time Friends Multiplayer */}
              <section className="ma2-glass rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Live Friends Match
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Win +150 pts · Real-time sync
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void createMultiplayerMatch()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Host Match
                  </button>
                </div>

                {matches.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {matches.slice(0, 6).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setActiveMatchId(m.id)}
                        className={`px-3 py-1.5 rounded-xl border text-xs whitespace-nowrap ${
                          activeMatch?.id === m.id
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {m.hostName.split(' ')[0]} ({m.status})
                      </button>
                    ))}
                  </div>
                )}

                {activeMatch ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        <strong>{activeMatch.hostName}</strong> (X) vs{' '}
                        <strong>{activeMatch.guestName || 'Waiting...'}</strong> (O)
                      </span>
                      {activeMatch.hostUid === currentUser.uid && (
                        <button
                          type="button"
                          onClick={() => void deleteDoc(doc(db, 'game_matches', activeMatch.id))}
                          className="text-rose-500 hover:text-rose-400"
                          aria-label="Delete match"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {activeMatch.status === 'open' &&
                      activeMatch.hostUid !== currentUser.uid && (
                        <button
                          type="button"
                          onClick={() => void joinMultiplayerMatch(activeMatch)}
                          className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                        >
                          Join Match as Player O
                        </button>
                      )}

                    <div className="grid grid-cols-3 gap-2 max-w-[220px] mx-auto">
                      {activeMatch.board.map((cell, i) => (
                        <button
                          key={i}
                          type="button"
                          disabled={
                            activeMatch.status !== 'active' ||
                            activeMatch.turnUid !== currentUser.uid ||
                            Boolean(cell)
                          }
                          onClick={() => void playMatchCell(activeMatch, i)}
                          className="aspect-square rounded-xl border border-slate-300 dark:border-white/15 bg-slate-100/70 dark:bg-white/5 text-xl font-display font-bold text-slate-900 dark:text-white disabled:opacity-75"
                        >
                          {cell}
                        </button>
                      ))}
                    </div>

                    <p className="text-center text-xs font-mono text-slate-500 dark:text-slate-400">
                      {activeMatch.status === 'finished'
                        ? activeMatch.isDraw
                          ? 'Match ended in a draw'
                          : `Winner: ${activeMatch.winnerUid === activeMatch.hostUid ? activeMatch.hostName : activeMatch.guestName}`
                        : activeMatch.status === 'open'
                          ? 'Waiting for a friend to join...'
                          : activeMatch.turnUid === currentUser.uid
                            ? 'Your turn!'
                            : 'Opponent turn...'}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                    Host a live Tic-Tac-Toe room so any circle friend can jump in!
                  </p>
                )}
              </section>
            </div>
          )}

          {gameTab === 'quiz' && (
            <section className="ma2-glass rounded-2xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Quiz Battle
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Score +40 pts per correct answer. Generate fresh AI trivia on any topic!
                  </p>
                </div>
                <form onSubmit={handleGenerateQuiz} className="flex gap-2">
                  <input
                    type="text"
                    value={quizTopic}
                    onChange={(e) => setQuizTopic(e.target.value)}
                    placeholder="Topic (e.g. Space, Movies)..."
                    className="px-3 py-1.5 rounded-xl ma2-input text-xs w-44 sm:w-52"
                  />
                  <button
                    type="submit"
                    disabled={generatingQuiz || !quizTopic.trim()}
                    className="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap"
                  >
                    {generatingQuiz ? 'Generating...' : 'AI Quiz'}
                  </button>
                </form>
              </div>

              {quizFinished ? (
                <div className="text-center py-8 space-y-4">
                  <Award className="w-10 h-10 text-amber-400 mx-auto" />
                  <h4 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    Quiz Complete: {quizCorrect} / {quizQuestions.length}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Points have been posted to this week&apos;s leaderboard.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuizIdx(0);
                      setQuizCorrect(0);
                      setQuizSelected(null);
                      setQuizFinished(false);
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                  >
                    Play Again
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs font-mono text-slate-500 dark:text-slate-400">
                    <span>
                      Question {quizIdx + 1} / {quizQuestions.length}
                    </span>
                    <span>Score: {quizCorrect * 40} pts</span>
                  </div>

                  <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {quizQuestions[quizIdx].question}
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {quizQuestions[quizIdx].options.map((opt, idx) => {
                      const picked = quizSelected === idx;
                      const isCorrect = idx === quizQuestions[quizIdx].correctIndex;
                      let btnClass =
                        'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/5 text-slate-800 dark:text-slate-200 hover:border-blue-500/40';
                      if (quizSelected !== null) {
                        if (isCorrect) {
                          btnClass =
                            'border-emerald-500 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200';
                        } else if (picked) {
                          btnClass =
                            'border-rose-500 bg-rose-500/20 text-rose-800 dark:text-rose-200';
                        }
                      }
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => answerQuiz(idx)}
                          className={`p-3.5 rounded-xl border text-left text-sm font-medium transition-colors ${btnClass}`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>

                  {quizSelected !== null && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {quizQuestions[quizIdx].explanation}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          {gameTab === 'word' && (
            <section className="ma2-glass rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Word Scramble Challenge
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Unscramble the 5-letter word. Fewer tries earn more points!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWordSeed((s) => s + 1);
                    setWordAttempts([]);
                    setWordSolved(false);
                    setWordGuess('');
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Next Word
                </button>
              </div>

              <div className="p-6 rounded-2xl bg-slate-100/80 dark:bg-black/35 border border-slate-200 dark:border-white/10 text-center space-y-2">
                <p className="font-mono text-3xl font-bold tracking-[0.35em] text-blue-600 dark:text-blue-300">
                  {wordSolved ? currentWordItem.word : scrambledWord}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hint: {currentWordItem.hint}
                </p>
              </div>

              <form onSubmit={submitWordGuess} className="flex gap-2">
                <input
                  type="text"
                  maxLength={8}
                  disabled={wordSolved}
                  value={wordGuess}
                  onChange={(e) => setWordGuess(e.target.value.toUpperCase())}
                  placeholder="Type your guess..."
                  className="flex-1 px-4 py-2.5 rounded-xl ma2-input font-mono text-sm uppercase"
                />
                <button
                  type="submit"
                  disabled={wordSolved || !wordGuess.trim()}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium"
                >
                  Submit
                </button>
              </form>

              {wordAttempts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {wordAttempts.map((a, i) => (
                    <span
                      key={i}
                      className={`px-2.5 py-1 rounded-lg font-mono text-xs border ${
                        a === currentWordItem.word
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-700 dark:text-emerald-200'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {a}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          {gameTab === 'number' && (
            <section className="ma2-glass rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Number Hunt (1–100)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Find the secret number between 1 and 100 using high/low clues.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSecretNum(Math.floor(Math.random() * 100) + 1);
                    setNumHints([]);
                    setNumSolved(false);
                    setNumInput('');
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  New Number
                </button>
              </div>

              <form onSubmit={submitNumberGuess} className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={100}
                  disabled={numSolved}
                  value={numInput}
                  onChange={(e) => setNumInput(e.target.value)}
                  placeholder="Enter 1 - 100"
                  className="flex-1 px-4 py-2.5 rounded-xl ma2-input font-mono text-sm"
                />
                <button
                  type="submit"
                  disabled={numSolved || !numInput}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium"
                >
                  Guess
                </button>
              </form>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {numHints.map((h, i) => (
                  <p
                    key={i}
                    className={`text-xs font-mono px-3 py-2 rounded-xl border ${
                      i === 0 && numSolved
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-200'
                        : 'bg-slate-100/70 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {h}
                  </p>
                ))}
              </div>
            </section>
          )}

          {gameTab === 'daily' && (
            <section className="ma2-glass rounded-2xl p-6 space-y-5">
              <div>
                <span className="font-mono text-xs text-violet-600 dark:text-violet-300">
                  DAILY CHALLENGE · {todayKey}
                </span>
                <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-1">
                  Circle Codeword of the Day (+200 pts)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Every member gets the exact same puzzle today. Clue: {dailyPuzzle.hint}
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-gradient-to-br from-blue-600/15 to-violet-600/15 border border-blue-500/30 text-center">
                <p className="font-mono text-3xl font-bold tracking-[0.35em] text-slate-900 dark:text-white">
                  {dailyResult === 'won'
                    ? dailyPuzzle.word
                    : scrambleWord(dailyPuzzle.word, 19)}
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (dailyGuess.trim().toUpperCase() === dailyPuzzle.word) {
                    setDailyResult('won');
                    void recordScore('daily', 200, `Cleared Daily Challenge (${todayKey})`);
                  } else {
                    setDailyResult('miss');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  disabled={dailyResult === 'won'}
                  value={dailyGuess}
                  onChange={(e) => setDailyGuess(e.target.value.toUpperCase())}
                  placeholder="Enter today's 5-letter word..."
                  className="flex-1 px-4 py-2.5 rounded-xl ma2-input font-mono text-sm uppercase"
                />
                <button
                  type="submit"
                  disabled={dailyResult === 'won' || !dailyGuess.trim()}
                  className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-medium"
                >
                  Unlock Daily Bonus
                </button>
              </form>

              {dailyResult === 'miss' && (
                <p className="text-xs text-rose-500">Not quite — check the clue and try again!</p>
              )}
              {dailyResult === 'won' && (
                <p className="text-xs text-emerald-600 dark:text-emerald-300 font-semibold">
                  Daily Challenge solved! +200 points added to the circle leaderboard.
                </p>
              )}
            </section>
          )}
        </div>

        {/* Right Column: Weekly Leaderboard & Recent Scores */}
        <div className="lg:col-span-4 space-y-6">
          <section className="ma2-glass rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crown className="w-4 h-4 text-amber-500" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Weekly Leaderboard
                </h3>
              </div>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {weekKey}
              </span>
            </div>

            {weeklyLeaderboard.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                Play any mini-game to claim rank #1 this week!
              </p>
            ) : (
              <div className="space-y-2.5">
                {weeklyLeaderboard.map((entry, idx) => {
                  const p = friends.find((f) => f.uid === entry.uid);
                  return (
                    <div
                      key={entry.uid}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs font-bold w-5 text-blue-600 dark:text-blue-300 tabular-nums">
                          #{idx + 1}
                        </span>
                        <MemberAvatar src={p?.avatarUrl} name={entry.displayName} size="xs" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {entry.displayName}
                          </p>
                          <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            {entry.games} games
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                        {entry.points} pts
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="ma2-glass rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Recent Wins
            </h3>
            {recentScores.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">No scores recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-white/10">
                {recentScores.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {s.displayName} · <span className="uppercase font-mono text-blue-600 dark:text-blue-300">{s.gameType}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {s.details}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">
                        +{s.score}
                      </p>
                      <p className="font-mono text-[10px] text-slate-400">
                        {formatRelativeTime(s.createdAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
