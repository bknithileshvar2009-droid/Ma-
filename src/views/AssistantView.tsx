import { useState } from 'react';
import {
  BookOpen,
  Bot,
  CalendarPlus,
  FileText,
  GraduationCap,
  HelpCircle,
  Send,
  Sparkles,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import type { Announcement, Profile } from '../types/ma2';

interface AssistantViewProps {
  currentUser: Profile;
  announcements: Announcement[];
}

type AssistantMode =
  | 'general'
  | 'quiz'
  | 'study_schedule'
  | 'summarize'
  | 'post_draft'
  | 'tutor'
  | 'group_activity';

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  quiz?: {
    topic?: string;
    questions?: Array<{
      question: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    }>;
  };
}

const MODES: Array<{
  id: AssistantMode;
  label: string;
  promptPlaceholder: string;
  icon: typeof Bot;
}> = [
  {
    id: 'general',
    label: 'Ask Anything',
    promptPlaceholder: 'Ask a question or brainstorm with MA² Assistant...',
    icon: Sparkles,
  },
  {
    id: 'summarize',
    label: 'Summarize Notices',
    promptPlaceholder: 'Summarize all recent circle announcements and action items...',
    icon: FileText,
  },
  {
    id: 'study_schedule',
    label: 'Study Plan',
    promptPlaceholder: 'Create a 5-day study timetable for Calculus & Physics (2h/day)...',
    icon: BookOpen,
  },
  {
    id: 'group_activity',
    label: 'Plan Activity',
    promptPlaceholder: 'Plan a Saturday night hangout or game tournament for 6 friends...',
    icon: CalendarPlus,
  },
  {
    id: 'post_draft',
    label: 'Write Post',
    promptPlaceholder: 'Draft a warm caption for our weekend hike photos...',
    icon: FileText,
  },
  {
    id: 'tutor',
    label: 'Study Tutor',
    promptPlaceholder: 'Explain how neural networks learn step-by-step...',
    icon: GraduationCap,
  },
  {
    id: 'quiz',
    label: 'Quiz Maker',
    promptPlaceholder: 'Generate a 5-question quiz on 90s sci-fi movies...',
    icon: HelpCircle,
  },
];

export function AssistantView({ currentUser, announcements }: AssistantViewProps) {
  const [mode, setMode] = useState<AssistantMode>('general');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'model',
      text: `Hi ${currentUser.displayName}! I'm your private MA² Assistant. Pick a mode above or ask me to summarize announcements, build a study schedule, tutor a topic, draft a post, plan a hangout, or generate a quiz.`,
    },
  ]);

  const activeMeta = MODES.find((m) => m.id === mode) || MODES[0];

  const sendPrompt = async (customPrompt?: string, overrideMode?: AssistantMode) => {
    const selectedMode = overrideMode || mode;
    const cleanPrompt = (customPrompt ?? prompt).trim();
    if (!cleanPrompt || !auth.currentUser) return;

    setError('');
    setLoading(true);
    const userTurn: ChatTurn = { id: `u_${Date.now()}`, role: 'user', text: cleanPrompt };
    setTurns((prev) => [...prev, userTurn]);
    if (!customPrompt) setPrompt('');

    try {
      const token = await auth.currentUser.getIdToken();
      const context =
        selectedMode === 'summarize'
          ? announcements
              .slice(0, 8)
              .map((a) => `${a.title}: ${a.body}`)
              .join('\n---\n')
          : '';

      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: selectedMode,
          prompt: cleanPrompt,
          context,
          history: turns.slice(-6).map((t) => ({ role: t.role, text: t.text })),
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        reply?: string;
        quiz?: ChatTurn['quiz'];
      };

      if (!res.ok) {
        throw new Error(data.error || 'Assistant could not respond right now.');
      }

      setTurns((prev) => [
        ...prev,
        {
          id: `m_${Date.now()}`,
          role: 'model',
          text: data.reply || 'Done.',
          quiz: data.quiz,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ma2-glass rounded-3xl overflow-hidden flex flex-col min-h-[600px] lg:h-[calc(100vh-140px)]">
      {/* Mode Selector Header */}
      <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-white/10 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                MA² AI Assistant
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Private authenticated helper for study plans, quizzes, summaries &amp; ideas
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading || announcements.length === 0}
            onClick={() => {
              setMode('summarize');
              void sendPrompt('Summarize the latest circle announcements for me.', 'summarize');
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-blue-500" />
            Quick Summarize Notices
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {MODES.map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap transition-colors ${
                  mode === m.id
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/5 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Conversation Stream */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
        {turns.map((turn) => (
          <div
            key={turn.id}
            className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 border space-y-3 ${
                turn.role === 'user'
                  ? 'bg-blue-600 text-white border-blue-500'
                  : 'bg-white/80 dark:bg-white/[0.04] border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100'
              }`}
            >
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{turn.text}</p>

              {turn.quiz?.questions && turn.quiz.questions.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
                  {turn.quiz.questions.map((q, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-slate-100/80 dark:bg-black/30 text-xs space-y-1.5"
                    >
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {idx + 1}. {q.question}
                      </p>
                      <ul className="space-y-1 pl-3">
                        {q.options.map((opt, oi) => (
                          <li
                            key={oi}
                            className={
                              oi === q.correctIndex
                                ? 'text-emerald-600 dark:text-emerald-300 font-semibold'
                                : 'text-slate-600 dark:text-slate-400'
                            }
                          >
                            {oi === q.correctIndex ? '✓ ' : '• '}
                            {opt}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            MA² Assistant is thinking...
          </div>
        )}
      </div>

      {error && (
        <div className="mx-4 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendPrompt();
        }}
        className="p-4 border-t border-slate-200 dark:border-white/10 flex items-center gap-2.5"
      >
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={activeMeta.promptPlaceholder}
          maxLength={3000}
          className="flex-1 px-4 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
        />
        <button
          type="submit"
          disabled={loading || !prompt.trim()}
          className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
