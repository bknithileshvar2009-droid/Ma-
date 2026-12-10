import { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  CalendarPlus,
  CheckCircle2,
  FileText,
  GraduationCap,
  HelpCircle,
  Languages,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import type { Announcement, CircleEvent, GalleryPost, Profile, WorkspaceDoc } from '../types/ma2';

interface AssistantViewProps {
  currentUser: Profile;
  announcements: Announcement[];
  posts?: GalleryPost[];
  events?: CircleEvent[];
  workspaces?: WorkspaceDoc[];
}

type AssistantMode =
  | 'general'
  | 'quiz'
  | 'study_schedule'
  | 'summarize'
  | 'post_draft'
  | 'tutor'
  | 'group_activity'
  | 'translate'
  | 'event_plan'
  | 'search_qa';

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  modelUsed?: string;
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

interface DiagnosticState {
  checking: boolean;
  testing: boolean;
  endpointOk: boolean | null;
  authenticated: boolean | null;
  apiKeyConfigured: boolean | null;
  primaryModel: string;
  fallbackModel: string;
  environment: string;
  testResult: {
    ok: boolean;
    modelUsed?: string;
    latencyMs?: number;
    message: string;
  } | null;
}

const MODES: Array<{
  id: AssistantMode;
  label: string;
  promptPlaceholder: string;
  icon: typeof Bot;
  usesCircleContext?: boolean;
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
    usesCircleContext: true,
  },
  {
    id: 'search_qa',
    label: 'Search Shared Content',
    promptPlaceholder: 'Ask about upcoming events, shared notes, or recent posts...',
    icon: Search,
    usesCircleContext: true,
  },
  {
    id: 'translate',
    label: 'Translate Text',
    promptPlaceholder: 'Paste a message or note you want translated...',
    icon: Languages,
  },
  {
    id: 'event_plan',
    label: 'Organize Event',
    promptPlaceholder: 'Plan a surprise birthday dinner schedule & checklist for 8 friends...',
    icon: CalendarPlus,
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

async function safeParseJson<T>(res: Response): Promise<{ okJson: boolean; data: T | null; rawText: string }> {
  const rawText = await res.text();
  try {
    const data = JSON.parse(rawText) as T;
    return { okJson: true, data, rawText };
  } catch {
    return { okJson: false, data: null, rawText };
  }
}

export function AssistantView({
  currentUser,
  announcements,
  posts = [],
  events = [],
  workspaces = [],
}: AssistantViewProps) {
  const [mode, setMode] = useState<AssistantMode>('general');
  const [prompt, setPrompt] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('Spanish');
  const [consentGranted, setConsentGranted] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [diag, setDiag] = useState<DiagnosticState>({
    checking: false,
    testing: false,
    endpointOk: null,
    authenticated: null,
    apiKeyConfigured: null,
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.5-flash-lite',
    environment: '',
    testResult: null,
  });

  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'model',
      text: `Hi ${currentUser.displayName}! I'm your private MA² AI Control companion. Tap one of the quick action chips below or ask me to summarize announcements, organize study schedules, plan circle events, translate snippets, or generate interactive quizzes.`,
    },
  ]);

  const activeMeta = MODES.find((m) => m.id === mode) || MODES[0];

  const fetchWithAuthRetry = async (url: string, init: RequestInit): Promise<Response> => {
    if (!auth.currentUser) {
      throw new Error('Please sign in with a verified email to use MA² AI Assistant.');
    }
    let token = await auth.currentUser.getIdToken();
    let res = await fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });
    if (res.status === 401) {
      token = await auth.currentUser.getIdToken(true);
      res = await fetch(url, {
        ...init,
        headers: {
          ...(init.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
    }
    return res;
  };

  const runStatusCheck = async () => {
    setDiag((prev) => ({ ...prev, checking: true }));
    try {
      const healthRes = await fetch('/api/health');
      const healthParsed = await safeParseJson<{
        ok?: boolean;
        geminiConfigured?: boolean;
        environment?: string;
      }>(healthRes);

      if (!healthRes.ok || !healthParsed.okJson || !healthParsed.data?.ok) {
        setDiag((prev) => ({
          ...prev,
          checking: false,
          endpointOk: false,
          authenticated: null,
          apiKeyConfigured: null,
          testResult: {
            ok: false,
            message: `Backend endpoint /api/health returned HTTP ${healthRes.status}. If viewing a published build, ensure the Express server (npm start) is running and republished.`,
          },
        }));
        return;
      }

      const statusRes = await fetchWithAuthRetry('/api/assistant/status', { method: 'GET' });
      const statusParsed = await safeParseJson<{
        ok?: boolean;
        authenticated?: boolean;
        apiKeyConfigured?: boolean;
        primaryModel?: string;
        fallbackModel?: string;
        environment?: string;
        error?: string;
      }>(statusRes);

      if (!statusRes.ok || !statusParsed.okJson || !statusParsed.data) {
        setDiag((prev) => ({
          ...prev,
          checking: false,
          endpointOk: true,
          authenticated: statusRes.status !== 401 && statusRes.status !== 403,
          apiKeyConfigured: Boolean(healthParsed.data?.geminiConfigured),
          environment: healthParsed.data?.environment || '',
          testResult: {
            ok: false,
            message: statusParsed.data?.error || `Auth status check returned HTTP ${statusRes.status}.`,
          },
        }));
        return;
      }

      setDiag((prev) => ({
        ...prev,
        checking: false,
        endpointOk: true,
        authenticated: Boolean(statusParsed.data?.authenticated),
        apiKeyConfigured: Boolean(statusParsed.data?.apiKeyConfigured),
        primaryModel: statusParsed.data?.primaryModel || 'gemini-4-hydrogen',
        fallbackModel: statusParsed.data?.fallbackModel || 'gemini-3.5-flash-lite',
        environment: statusParsed.data?.environment || '',
      }));
    } catch (err) {
      setDiag((prev) => ({
        ...prev,
        checking: false,
        endpointOk: false,
        testResult: {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to reach /api/assistant.',
        },
      }));
    }
  };

  const runLiveTest = async () => {
    setDiag((prev) => ({ ...prev, testing: true, testResult: null }));
    try {
      const res = await fetchWithAuthRetry('/api/assistant/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const parsed = await safeParseJson<{
        ok?: boolean;
        apiKeyConfigured?: boolean;
        modelUsed?: string;
        latencyMs?: number;
        reply?: string;
        error?: string;
      }>(res);

      if (!parsed.okJson || !parsed.data) {
        setDiag((prev) => ({
          ...prev,
          testing: false,
          endpointOk: false,
          testResult: {
            ok: false,
            message: `Endpoint /api/assistant/test returned HTTP ${res.status} (non-JSON). Confirm the full-stack server is deployed and republished.`,
          },
        }));
        return;
      }

      const payload = parsed.data;
      setDiag((prev) => ({
        ...prev,
        testing: false,
        endpointOk: true,
        authenticated: res.status !== 401 && res.status !== 403,
        apiKeyConfigured: payload.apiKeyConfigured ?? prev.apiKeyConfigured,
        testResult: payload.ok
          ? {
              ok: true,
              modelUsed: payload.modelUsed,
              latencyMs: payload.latencyMs,
              message: `Connected cleanly via ${payload.modelUsed} in ${payload.latencyMs}ms ("${payload.reply}").`,
            }
          : {
              ok: false,
              latencyMs: payload.latencyMs,
              message: payload.error || `Test failed with HTTP ${res.status}.`,
            },
      }));
    } catch (err) {
      setDiag((prev) => ({
        ...prev,
        testing: false,
        testResult: {
          ok: false,
          message: err instanceof Error ? err.message : 'Connectivity test failed.',
        },
      }));
    }
  };

  useEffect(() => {
    if (showDiagnostics && diag.endpointOk === null) {
      void runStatusCheck();
    }
  }, [showDiagnostics]);

  const buildAuthorizedContext = (selectedMode: AssistantMode): string => {
    if (!consentGranted) return '';

    if (selectedMode === 'summarize') {
      return announcements
        .slice(0, 8)
        .map((a) => `[Announcement] ${a.title}: ${a.body}`)
        .join('\n---\n');
    }

    if (selectedMode === 'search_qa') {
      const aBlock = announcements
        .slice(0, 6)
        .map((a) => `[Notice] ${a.title}: ${a.body}`)
        .join('\n');
      const eBlock = events
        .slice(0, 6)
        .map((ev) => `[Event ${ev.eventDate}] ${ev.title} at ${ev.location}: ${ev.description}`)
        .join('\n');
      const pBlock = posts
        .slice(0, 6)
        .map((p) => `[Post by ${p.authorName}] ${p.caption}`)
        .join('\n');
      const wBlock = workspaces
        .filter((w) => w.visibility === 'circle')
        .slice(0, 4)
        .map((w) => `[Workspace ${w.title}] ${w.content.slice(0, 260)}`)
        .join('\n');

      return [aBlock, eBlock, pBlock, wBlock].filter(Boolean).join('\n\n').slice(0, 7500);
    }

    if (selectedMode === 'event_plan' && events.length > 0) {
      return events
        .slice(0, 4)
        .map((ev) => `[Existing Event ${ev.eventDate}] ${ev.title} (${ev.location})`)
        .join('\n');
    }

    return '';
  };

  const sendPrompt = async (customPrompt?: string, overrideMode?: AssistantMode) => {
    const selectedMode = overrideMode || mode;
    const cleanPrompt = (customPrompt ?? prompt).trim();
    if (!cleanPrompt || !auth.currentUser) return;

    const meta = MODES.find((m) => m.id === selectedMode);
    if (meta?.usesCircleContext && !consentGranted) {
      setError('Enable the "AI Context Consent" toggle above before sharing circle notices or content with AI.');
      return;
    }

    setError('');
    setLoading(true);
    const userTurn: ChatTurn = { id: `u_${Date.now()}`, role: 'user', text: cleanPrompt };
    setTurns((prev) => [...prev, userTurn]);
    if (!customPrompt) setPrompt('');

    try {
      const context = buildAuthorizedContext(selectedMode);

      const res = await fetchWithAuthRetry('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: selectedMode,
          prompt: cleanPrompt,
          context,
          consentGranted,
          targetLanguage: selectedMode === 'translate' ? targetLanguage : undefined,
          history: turns.slice(-6).map((t) => ({ role: t.role, text: t.text })),
        }),
      });

      const parsed = await safeParseJson<{
        error?: string;
        reply?: string;
        modelUsed?: string;
        quiz?: ChatTurn['quiz'];
      }>(res);

      if (!parsed.okJson || !parsed.data) {
        throw new Error(
          `AI endpoint returned HTTP ${res.status} instead of JSON. If using a published link, ensure the server backend is active and republished.`,
        );
      }

      if (!res.ok) {
        throw new Error(parsed.data.error || `Assistant error (HTTP ${res.status}).`);
      }

      setTurns((prev) => [
        ...prev,
        {
          id: `m_${Date.now()}`,
          role: 'model',
          text: parsed.data?.reply || 'Done.',
          modelUsed: parsed.data?.modelUsed,
          quiz: parsed.data?.quiz,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  const quickActionChips: Array<{
    id: string;
    label: string;
    mode: AssistantMode;
    promptText: string;
    icon: typeof FileText;
    requiresAnnouncements?: boolean;
  }> = [
    {
      id: 'chip_summarize',
      label: 'Summarize Announcements',
      mode: 'summarize',
      promptText:
        announcements.length > 0
          ? 'Summarize all recent circle announcements, important dates, and action items.'
          : 'Summarize what our circle should post in Announcements to keep everyone coordinated.',
      icon: FileText,
    },
    {
      id: 'chip_study',
      label: 'Organize Study Schedule',
      mode: 'study_schedule',
      promptText:
        'Organize a balanced 7-day study schedule with 90-minute focus blocks, short breaks, and a group review session.',
      icon: BookOpen,
    },
    {
      id: 'chip_event',
      label: 'Plan Circle Event',
      mode: 'event_plan',
      promptText:
        'Plan a memorable weekend circle hangout with an agenda, roles, snack/prep checklist, and backup indoor option.',
      icon: CalendarPlus,
    },
  ];

  return (
    <div className="ma2-glass rounded-3xl overflow-hidden flex flex-col min-h-[640px] lg:h-[calc(100vh-140px)]">
      {/* Mode Selector + Privacy Consent + Diagnostics Toggle */}
      <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                MA² AI Control
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Consent-gated helper for summaries, schedules, event planning, translations &amp; quizzes
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-100/80 dark:bg-white/5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={consentGranted}
                onChange={(e) => setConsentGranted(e.target.checked)}
                className="accent-emerald-600"
              />
              <ShieldCheck
                className={`w-3.5 h-3.5 ${consentGranted ? 'text-emerald-500' : 'text-slate-400'}`}
              />
              <span className="text-slate-700 dark:text-slate-200">
                AI Context Consent {consentGranted ? 'ON' : 'OFF'}
              </span>
            </label>

            <button
              type="button"
              onClick={() => setShowDiagnostics((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                showDiagnostics
                  ? 'bg-violet-600 text-white border-violet-600'
                  : 'border-slate-300 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              Diagnostics
            </button>
          </div>
        </div>

        {/* Diagnostic & Connectivity Verification Panel */}
        {showDiagnostics && (
          <div className="rounded-2xl border border-blue-500/25 bg-slate-100/80 dark:bg-black/30 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <Activity className="w-4 h-4 text-blue-500" />
                Gemini Server &amp; Endpoint Diagnostics
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={diag.checking}
                  onClick={() => void runStatusCheck()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-white/5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                >
                  <RefreshCw className={`w-3 h-3 ${diag.checking ? 'animate-spin' : ''}`} />
                  Refresh Status
                </button>
                <button
                  type="button"
                  disabled={diag.testing}
                  onClick={() => void runLiveTest()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-[11px] font-medium"
                >
                  <Sparkles className="w-3 h-3" />
                  {diag.testing ? 'Testing Gemini...' : 'Test Gemini Connection'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2 rounded-xl bg-white/70 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
                <p className="font-mono text-slate-500 uppercase text-[10px]">API Endpoint</p>
                <p className="font-semibold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1">
                  {diag.endpointOk === true ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Reachable
                    </>
                  ) : diag.endpointOk === false ? (
                    <>
                      <XCircle className="w-3.5 h-3.5 text-rose-500" /> Unreachable
                    </>
                  ) : (
                    'Checking...'
                  )}
                </p>
              </div>
              <div className="p-2 rounded-xl bg-white/70 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
                <p className="font-mono text-slate-500 uppercase text-[10px]">Gemini Key</p>
                <p className="font-semibold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1">
                  {diag.apiKeyConfigured === true ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Configured
                    </>
                  ) : diag.apiKeyConfigured === false ? (
                    <>
                      <XCircle className="w-3.5 h-3.5 text-rose-500" /> Missing Secret
                    </>
                  ) : (
                    'Checking...'
                  )}
                </p>
              </div>
              <div className="p-2 rounded-xl bg-white/70 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
                <p className="font-mono text-slate-500 uppercase text-[10px]">Firebase Auth</p>
                <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {diag.authenticated === true
                    ? 'Verified Token'
                    : diag.authenticated === false
                      ? 'Token Rejected'
                      : 'Checking...'}
                </p>
              </div>
              <div className="p-2 rounded-xl bg-white/70 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
                <p className="font-mono text-slate-500 uppercase text-[10px]">Models</p>
                <p className="font-mono text-[10px] text-slate-700 dark:text-slate-300 mt-0.5 truncate">
                  {diag.primaryModel} → {diag.fallbackModel}
                </p>
              </div>
            </div>

            {diag.testResult && (
              <div
                className={`rounded-xl px-3 py-2 text-xs border flex items-start gap-2 ${
                  diag.testResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-200'
                }`}
              >
                {diag.testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{diag.testResult.message}</span>
              </div>
            )}
          </div>
        )}

        {/* Quick Action Prompt Chips */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Quick Actions:
          </span>
          {quickActionChips.map((chip) => {
            const ChipIcon = chip.icon;
            return (
              <button
                key={chip.id}
                type="button"
                disabled={loading}
                onClick={() => {
                  setMode(chip.mode);
                  void sendPrompt(chip.promptText, chip.mode);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20 disabled:opacity-40 text-xs font-medium text-blue-700 dark:text-blue-200 transition-colors"
              >
                <ChipIcon className="w-3.5 h-3.5" />
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Mode Selector */}
        <div className="flex flex-wrap gap-1.5 items-center">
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

          {mode === 'translate' && (
            <select
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value)}
              aria-label="Target language"
              className="px-2.5 py-1.5 rounded-xl ma2-input text-xs"
            >
              {['English', 'Spanish', 'French', 'Hindi', 'Tamil', 'Japanese', 'German', 'Korean'].map(
                (lang) => (
                  <option key={lang} value={lang}>
                    To: {lang}
                  </option>
                ),
              )}
            </select>
          )}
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
              className={`max-w-[90%] sm:max-w-[78%] rounded-2xl px-4 py-3 border space-y-3 ${
                turn.role === 'user'
                  ? 'bg-blue-600 text-white border-blue-500'
                  : 'bg-white/80 dark:bg-white/[0.04] border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100'
              }`}
            >
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{turn.text}</p>

              {turn.modelUsed && (
                <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                  Model: {turn.modelUsed}
                </p>
              )}

              {turn.quiz?.questions && turn.quiz.questions.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
                  {turn.quiz.questions.map((q, idx) => {
                    const ansKey = `${turn.id}_${idx}`;
                    const picked = selectedAnswers[ansKey];
                    return (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-slate-100/80 dark:bg-black/30 text-xs space-y-2"
                      >
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {idx + 1}. {q.question}
                        </p>
                        <div className="space-y-1">
                          {q.options.map((opt, oi) => {
                            const revealed = picked !== undefined;
                            const isCorrect = oi === q.correctIndex;
                            const isPicked = picked === oi;
                            return (
                              <button
                                key={oi}
                                type="button"
                                onClick={() =>
                                  setSelectedAnswers((prev) => ({ ...prev, [ansKey]: oi }))
                                }
                                className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors ${
                                  revealed && isCorrect
                                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-700 dark:text-emerald-200 font-semibold'
                                    : revealed && isPicked && !isCorrect
                                      ? 'bg-rose-500/20 border-rose-500/50 text-rose-700 dark:text-rose-200'
                                      : 'border-slate-200 dark:border-white/10 hover:bg-white/60 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {picked !== undefined && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            MA² AI Control is thinking...
          </div>
        )}
      </div>

      {error && (
        <div className="mx-4 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setShowDiagnostics(true)}
            className="underline font-medium shrink-0"
          >
            Run Diagnostics
          </button>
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
