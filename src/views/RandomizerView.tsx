import { useEffect, useRef, useState } from 'react';
import {
  Compass,
  Dices,
  HelpCircle,
  Scale,
  Shuffle,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Profile } from '../types/ma2';
import { MemberAvatar } from '../components/MemberAvatar';

interface RandomizerViewProps {
  currentUser: Profile;
  friends: Profile[];
}

const WHEEL_COLORS = ['#2563EB', '#7C3AED', '#059669', '#D97706', '#DB2777', '#0891B2', '#4F46E5', '#DC2626'];

const ICEBREAKER_QUESTIONS = [
  'What is one memory from this past year you would relive right now?',
  'If our MA² circle launched a midnight cafe, what would be on the menu?',
  'Which song instantly puts the whole squad in a better mood?',
  'What skill or hobby do you secretly want the group to learn together?',
  'Where should our next group trip or celebration meetup happen?',
  'What is the funniest inside joke only this circle understands?',
  'If you could teleport our group anywhere for 24 hours, where do we go?',
  'Who in the circle is most likely to survive a sci-fi space mission?',
];

const ACTIVITY_IDEAS = [
  'Late-Night Trivia & Tic-Tac-Toe Championship',
  '25-Min Co-Study Sprint + Lo-Fi Listening Room',
  'Synchronized Movie Watch & Live Reactions',
  'Photo Dump Throwback & Memory Map Pinning',
  'Digital Whiteboard Pictionary Battle',
  'Weekend Sunset Walk & Coffee Meetup',
  'Playlist Draft: Everyone Picks 2 Tracks',
  'Design Each Other’s Universe Avatars',
];

export function RandomizerView({ currentUser, friends }: RandomizerViewProps) {
  // Spin the wheel state
  const [wheelInput, setWheelInput] = useState(
    'Movie Night\nTrivia Battle\nCo-Study Sprint\nLate Night Chat\nMusic Listening\nMemory Map',
  );
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [wheelWinner, setWheelWinner] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Pickers state
  const [pickedMember, setPickedMember] = useState<Profile | null>(null);
  const [teamCount, setTeamCount] = useState(2);
  const [teams, setTeams] = useState<Profile[][]>([]);
  const [question, setQuestion] = useState(ICEBREAKER_QUESTIONS[0]);
  const [activity, setActivity] = useState(ACTIVITY_IDEAS[0]);
  const [decisionOptions, setDecisionOptions] = useState('Pizza\nTacos\nSushi\nHome-cooked Pasta');
  const [decisionResult, setDecisionResult] = useState<{ pick: string; runnerUp: string } | null>(null);

  const wheelOptions = wheelInput
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);

  // Draw HTML5 Canvas Wheel
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 300;
    const cx = size / 2;
    const cy = size / 2;
    const radius = 136;
    ctx.clearRect(0, 0, size, size);

    const items = wheelOptions.length > 0 ? wheelOptions : ['Add Options'];
    const slice = (Math.PI * 2) / items.length;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    items.forEach((label, idx) => {
      const start = idx * slice;
      const end = start + slice;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = WHEEL_COLORS[idx % WHEEL_COLORS.length];
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.save();
      ctx.rotate(start + slice / 2);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 12px Inter, sans-serif';
      const trimmed = label.length > 15 ? `${label.slice(0, 14)}…` : label;
      ctx.fillText(trimmed, radius - 14, 4);
      ctx.restore();
    });

    ctx.restore();

    // Center hub
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fillStyle = '#0B1120';
    ctx.fill();
    ctx.strokeStyle = '#60A5FA';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Top pointer
    ctx.beginPath();
    ctx.moveTo(cx - 10, 6);
    ctx.lineTo(cx + 10, 6);
    ctx.lineTo(cx, 24);
    ctx.closePath();
    ctx.fillStyle = '#F59E0B';
    ctx.fill();
  }, [angle, wheelOptions]);

  const handleSpinWheel = () => {
    if (spinning || wheelOptions.length < 2) return;
    setSpinning(true);
    setWheelWinner('');

    const startAngle = angle;
    const extraTurns = Math.PI * 2 * (4 + Math.random() * 3);
    const targetAngle = startAngle + extraTurns;
    const duration = 2600;
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = startAngle + (targetAngle - startAngle) * eased;
      setAngle(current);

      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        setSpinning(false);
        const slice = (Math.PI * 2) / wheelOptions.length;
        // Pointer is at -Math.PI/2 (top)
        const normalized = (((-Math.PI / 2 - current) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const idx = Math.floor(normalized / slice) % wheelOptions.length;
        setWheelWinner(wheelOptions[idx]);
      }
    };

    requestAnimationFrame(step);
  };

  const handlePickMember = () => {
    const pool = friends.length > 0 ? friends : [currentUser];
    const picked = pool[Math.floor(Math.random() * pool.length)];
    setPickedMember(picked);
  };

  const handleGenerateTeams = () => {
    const pool = [...(friends.length > 0 ? friends : [currentUser])];
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const buckets: Profile[][] = Array.from({ length: teamCount }, () => []);
    pool.forEach((m, idx) => {
      buckets[idx % teamCount].push(m);
    });
    setTeams(buckets);
  };

  const handleDecide = () => {
    const opts = decisionOptions
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (opts.length === 0) return;
    const shuffled = [...opts].sort(() => Math.random() - 0.5);
    setDecisionResult({
      pick: shuffled[0],
      runnerUp: shuffled[1] || shuffled[0],
    });
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Interactive Spin-the-Wheel */}
        <section className="ma2-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Dices className="w-5 h-5 text-blue-500" />
                Spin the MA² Wheel
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Customize slices (one per line) and spin for an instant fair pick.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="shrink-0 flex flex-col items-center gap-3">
              <canvas
                ref={canvasRef}
                width={300}
                height={300}
                className="w-[260px] h-[260px] sm:w-[290px] sm:h-[290px]"
              />
              <button
                type="button"
                disabled={spinning || wheelOptions.length < 2}
                onClick={handleSpinWheel}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:opacity-95 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                {spinning ? 'Spinning...' : 'Spin Wheel'}
              </button>
            </div>

            <div className="flex-1 w-full space-y-3">
              <label className="block text-[11px] font-mono uppercase text-slate-500">
                Wheel Slices ({wheelOptions.length}/12)
              </label>
              <textarea
                value={wheelInput}
                onChange={(e) => setWheelInput(e.target.value)}
                rows={7}
                className="w-full px-3 py-2.5 rounded-xl ma2-input text-xs resize-none"
              />
              {wheelWinner && (
                <div className="p-3 rounded-2xl border border-amber-500/40 bg-amber-500/15 text-xs">
                  <span className="font-mono uppercase text-amber-600 dark:text-amber-300">Winner: </span>
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    {wheelWinner}
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Member Picker & Team Generator */}
        <section className="ma2-glass rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-500" />
                Random Member Picker
              </h3>
              <button
                type="button"
                onClick={handlePickMember}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
              >
                Pick Friend
              </button>
            </div>

            {pickedMember ? (
              <div className="p-3.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 flex items-center gap-3">
                <MemberAvatar
                  src={pickedMember.avatarUrl}
                  name={pickedMember.displayName}
                  size="md"
                  isOnline={pickedMember.isOnline}
                  showPresence
                />
                <div>
                  <p className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {pickedMember.displayName}
                  </p>
                  <p className="text-xs font-mono text-emerald-700 dark:text-emerald-300">
                    @{pickedMember.username} • Selected!
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tap &ldquo;Pick Friend&rdquo; to randomly choose someone from the {friends.length} approved circle members.
              </p>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-violet-500" />
                Random Team Generator
              </h3>
              <div className="flex items-center gap-2">
                <select
                  value={teamCount}
                  onChange={(e) => setTeamCount(Number(e.target.value))}
                  aria-label="Number of teams"
                  className="px-2.5 py-1.5 rounded-xl ma2-input text-xs"
                >
                  <option value={2}>2 Teams</option>
                  <option value={3}>3 Teams</option>
                  <option value={4}>4 Teams</option>
                </select>
                <button
                  type="button"
                  onClick={handleGenerateTeams}
                  className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Shuffle
                </button>
              </div>
            </div>

            {teams.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {teams.map((team, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.03] space-y-1.5"
                  >
                    <p className="text-[11px] font-mono uppercase text-violet-500 font-semibold">
                      Squad {idx + 1} ({team.length})
                    </p>
                    {team.map((m) => (
                      <p key={m.uid} className="text-xs text-slate-800 dark:text-slate-200">
                        • {m.displayName}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Question Generator, Activity Selector & Group Decision Maker */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <section className="ma2-glass rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-blue-500" />
              Random Question
            </h3>
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed min-h-[72px]">
              &ldquo;{question}&rdquo;
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setQuestion(ICEBREAKER_QUESTIONS[Math.floor(Math.random() * ICEBREAKER_QUESTIONS.length)])
            }
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
          >
            New Icebreaker
          </button>
        </section>

        <section className="ma2-glass rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Compass className="w-4 h-4 text-violet-500" />
              Activity Selector
            </h3>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-100 leading-relaxed min-h-[72px]">
              {activity}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setActivity(ACTIVITY_IDEAS[Math.floor(Math.random() * ACTIVITY_IDEAS.length)])
            }
            className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
          >
            Pick Next Activity
          </button>
        </section>

        <section className="ma2-glass rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Scale className="w-4 h-4 text-amber-500" />
            Group Decision Maker
          </h3>
          <textarea
            value={decisionOptions}
            onChange={(e) => setDecisionOptions(e.target.value)}
            rows={3}
            placeholder="One choice per line..."
            className="w-full px-3 py-2 rounded-xl ma2-input text-xs resize-none"
          />
          <button
            type="button"
            onClick={handleDecide}
            className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
          >
            Make Final Call
          </button>
          {decisionResult && (
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">
                Chosen: {decisionResult.pick}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Backup: {decisionResult.runnerUp}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
