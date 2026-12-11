import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckSquare,
  Download,
  Eraser,
  FileText,
  History,
  Lock,
  PenTool,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  OperationType,
  db,
  formatRelativeTime,
  handleFirestoreError,
  toMillis,
} from '../lib/firebase';
import { uploadWorkspaceFile } from '../lib/media';
import type {
  Profile,
  WorkspaceDoc,
  WorkspacePoint,
  WorkspaceStroke,
  WorkspaceTask,
  WorkspaceVersion,
} from '../types/ma2';

interface WorkspaceViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  workspaces: WorkspaceDoc[];
  tasks: WorkspaceTask[];
}

const COLORS = ['#38BDF8', '#A78BFA', '#34D399', '#FBBF24', '#FB7185', '#FFFFFF'];

export function WorkspaceView({
  currentUser,
  isAdmin,
  friends,
  workspaces,
  tasks,
}: WorkspaceViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(workspaces[0]?.id || null);

  // Create form
  const [showNew, setShowNew] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<WorkspaceDoc['docType']>('document');
  const [newVisibility, setNewVisibility] = useState<'circle' | 'restricted'>('circle');
  const [newAllowed, setNewAllowed] = useState<string[]>([]);

  // Active editor state
  const selectedDoc = useMemo(
    () => workspaces.find((w) => w.id === selectedId) || workspaces[0] || null,
    [workspaces, selectedId],
  );
  const [draftContent, setDraftContent] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [versionSummary, setVersionSummary] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  // Versions & Whiteboard strokes
  const [versions, setVersions] = useState<WorkspaceVersion[]>([]);
  const [strokes, setStrokes] = useState<WorkspaceStroke[]>([]);
  const [tool, setTool] = useState<WorkspaceStroke['tool']>('pen');
  const [strokeColor, setStrokeColor] = useState('#38BDF8');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [drawing, setDrawing] = useState(false);
  const currentPointsRef = useRef<WorkspacePoint[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Task creation
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssigneeUid, setTaskAssigneeUid] = useState(currentUser.uid);
  const [taskDue, setTaskDue] = useState('');

  useEffect(() => {
    if (selectedDoc) {
      setDraftTitle(selectedDoc.title);
      setDraftContent(selectedDoc.content);
    }
  }, [selectedDoc?.id, selectedDoc?.updatedAt]);

  useEffect(() => {
    if (!selectedDoc) {
      setVersions([]);
      setStrokes([]);
      return;
    }
    const unsubVer = onSnapshot(
      query(
        collection(db, 'workspaces', selectedDoc.id, 'versions'),
        orderBy('version', 'desc'),
      ),
      (snap) => {
        setVersions(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceVersion, 'id'>) })),
        );
      },
      () => {},
    );

    const unsubStrokes = onSnapshot(
      query(
        collection(db, 'workspaces', selectedDoc.id, 'strokes'),
        orderBy('createdAt', 'asc'),
      ),
      (snap) => {
        setStrokes(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceStroke, 'id'>) })),
        );
      },
      () => {},
    );

    return () => {
      unsubVer();
      unsubStrokes();
    };
  }, [selectedDoc?.id]);

  // Render whiteboard canvas strokes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || selectedDoc?.docType !== 'whiteboard') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#070B14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < canvas.width; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    const drawStroke = (s: { color: string; width: number; tool: WorkspaceStroke['tool']; points: WorkspacePoint[] }) => {
      if (s.points.length === 0) return;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = s.tool === 'highlighter' ? 0.35 : 1;

      if (s.tool === 'rect' && s.points.length >= 2) {
        const start = s.points[0];
        const end = s.points[s.points.length - 1];
        ctx.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y);
      } else if (s.tool === 'line' && s.points.length >= 2) {
        const start = s.points[0];
        const end = s.points[s.points.length - 1];
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i += 1) {
          ctx.lineTo(s.points[i].x, s.points[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    strokes.forEach((s) => drawStroke(s));
  }, [strokes, selectedDoc?.docType]);

  const canEdit = Boolean(
    selectedDoc &&
      (isAdmin ||
        selectedDoc.ownerUid === currentUser.uid ||
        selectedDoc.visibility === 'circle' ||
        selectedDoc.editorUids.includes(currentUser.uid)),
  );

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setError('');
    try {
      const ref = await addDoc(collection(db, 'workspaces'), {
        title: newTitle.trim().slice(0, 100),
        docType: newType,
        content: newType === 'whiteboard' ? 'Collaborative Canvas' : '',
        sharedFileUrl: '',
        sharedFileName: '',
        visibility: newVisibility,
        allowedUids:
          newVisibility === 'restricted'
            ? Array.from(new Set([currentUser.uid, ...newAllowed]))
            : [currentUser.uid],
        editorUids:
          newVisibility === 'restricted'
            ? Array.from(new Set([currentUser.uid, ...newAllowed]))
            : [currentUser.uid],
        ownerUid: currentUser.uid,
        ownerName: currentUser.displayName,
        version: 1,
        lastEditedByName: currentUser.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSelectedId(ref.id);
      setNewTitle('');
      setShowNew(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'workspaces');
    }
  };

  const handleSaveDoc = async (commitSnapshot: boolean) => {
    if (!selectedDoc || !canEdit) return;
    setSaving(true);
    setStatusMsg('');
    try {
      const nextVersion = selectedDoc.version + 1;
      await updateDoc(doc(db, 'workspaces', selectedDoc.id), {
        title: draftTitle.trim().slice(0, 100) || selectedDoc.title,
        content: draftContent.slice(0, 30000),
        version: nextVersion,
        lastEditedByName: currentUser.displayName,
        updatedAt: serverTimestamp(),
      });

      if (commitSnapshot) {
        await addDoc(collection(db, 'workspaces', selectedDoc.id, 'versions'), {
          workspaceId: selectedDoc.id,
          version: nextVersion,
          content: draftContent.slice(0, 30000),
          savedByUid: currentUser.uid,
          savedByName: currentUser.displayName,
          summary: versionSummary.trim().slice(0, 160) || `Snapshot v${nextVersion}`,
          createdAt: serverTimestamp(),
        });
        setVersionSummary('');
      }
      setStatusMsg(commitSnapshot ? `Saved snapshot v${nextVersion}` : 'Changes synced');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${selectedDoc.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreVersion = async (v: WorkspaceVersion) => {
    if (!selectedDoc || !canEdit) return;
    setDraftContent(v.content);
    await updateDoc(doc(db, 'workspaces', selectedDoc.id), {
      content: v.content,
      version: selectedDoc.version + 1,
      lastEditedByName: currentUser.displayName,
      updatedAt: serverTimestamp(),
    });
    setStatusMsg(`Restored content from v${v.version}`);
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedDoc || !canEdit) return;
    setUploadingFile(true);
    setError('');
    try {
      const res = await uploadWorkspaceFile(file, currentUser.uid);
      await updateDoc(doc(db, 'workspaces', selectedDoc.id), {
        sharedFileUrl: res.url,
        sharedFileName: res.fileName.slice(0, 160),
        version: selectedDoc.version + 1,
        lastEditedByName: currentUser.displayName,
        updatedAt: serverTimestamp(),
      });
      setStatusMsg(`Attached ${res.fileName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingFile(false);
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): WorkspacePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) / rect.width) * canvas.width),
      y: Math.round(((e.clientY - rect.top) / rect.height) * canvas.height),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canEdit || !canvasRef.current) return;
    setDrawing(true);
    currentPointsRef.current = [getCanvasPoint(e)];
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing || !canvasRef.current) return;
    const pt = getCanvasPoint(e);
    currentPointsRef.current.push(pt);
    const ctx = canvasRef.current.getContext('2d');
    if (ctx && currentPointsRef.current.length >= 2 && (tool === 'pen' || tool === 'highlighter')) {
      const prev = currentPointsRef.current[currentPointsRef.current.length - 2];
      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidth;
      ctx.lineCap = 'round';
      ctx.globalAlpha = tool === 'highlighter' ? 0.35 : 1;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      ctx.restore();
    }
  };

  const handlePointerUp = async () => {
    if (!drawing || !selectedDoc) return;
    setDrawing(false);
    const pts = currentPointsRef.current.slice(0, 580);
    currentPointsRef.current = [];
    if (pts.length === 0) return;

    try {
      await addDoc(collection(db, 'workspaces', selectedDoc.id, 'strokes'), {
        workspaceId: selectedDoc.id,
        authorUid: currentUser.uid,
        color: strokeColor,
        width: strokeWidth,
        tool,
        points: pts,
        createdAt: serverTimestamp(),
      });
    } catch {
      // ignore transient stroke error
    }
  };

  const handleClearCanvas = async () => {
    if (!selectedDoc) return;
    for (const s of strokes) {
      if (s.authorUid === currentUser.uid || selectedDoc.ownerUid === currentUser.uid || isAdmin) {
        await deleteDoc(doc(db, 'workspaces', selectedDoc.id, 'strokes', s.id)).catch(() => {});
      }
    }
  };

  const handleDownloadCanvas = () => {
    if (!canvasRef.current || !selectedDoc) return;
    const link = document.createElement('a');
    link.download = `${selectedDoc.title.replace(/\s+/g, '_')}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoc || !taskTitle.trim()) return;
    const assignee = friends.find((f) => f.uid === taskAssigneeUid) || currentUser;
    try {
      await addDoc(collection(db, 'workspace_tasks'), {
        workspaceId: selectedDoc.id,
        title: taskTitle.trim().slice(0, 140),
        assigneeUid: assignee.uid,
        assigneeName: assignee.displayName,
        creatorUid: currentUser.uid,
        status: 'todo',
        dueDate: taskDue,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTaskTitle('');
      setTaskDue('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'workspace_tasks');
    }
  };

  const docTasks = useMemo(
    () =>
      selectedDoc
        ? tasks
            .filter((t) => t.workspaceId === selectedDoc.id)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        : [],
    [tasks, selectedDoc],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Sidebar: Workspace Documents */}
      <aside className="lg:col-span-4 ma2-glass rounded-3xl p-5 space-y-4 h-fit">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            NOVA Notes &amp; Workspaces ({workspaces.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowNew((p) => !p)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        {showNew && (
          <form
            onSubmit={handleCreateWorkspace}
            className="p-3.5 rounded-2xl border border-blue-500/30 bg-blue-600/5 space-y-3"
          >
            <input
              type="text"
              required
              maxLength={100}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Workspace title..."
              className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as WorkspaceDoc['docType'])}
                className="px-2.5 py-2 rounded-xl ma2-input text-xs"
              >
                <option value="document">Shared Document</option>
                <option value="note">Shared Notes</option>
                <option value="whiteboard">Whiteboard</option>
                <option value="file">File Share</option>
              </select>
              <select
                value={newVisibility}
                onChange={(e) => setNewVisibility(e.target.value as 'circle' | 'restricted')}
                className="px-2.5 py-2 rounded-xl ma2-input text-xs"
              >
                <option value="circle">Whole Circle</option>
                <option value="restricted">Restricted ACL</option>
              </select>
            </div>
            {newVisibility === 'restricted' && (
              <div className="max-h-28 overflow-y-auto space-y-1 text-xs">
                {friends
                  .filter((f) => f.uid !== currentUser.uid)
                  .map((f) => (
                    <label key={f.uid} className="flex items-center justify-between px-2 py-1">
                      <span>{f.displayName}</span>
                      <input
                        type="checkbox"
                        checked={newAllowed.includes(f.uid)}
                        onChange={() =>
                          setNewAllowed((p) =>
                            p.includes(f.uid) ? p.filter((x) => x !== f.uid) : [...p, f.uid],
                          )
                        }
                      />
                    </label>
                  ))}
              </div>
            )}
            <button
              type="submit"
              className="w-full py-2 rounded-xl bg-blue-600 text-white text-xs font-medium"
            >
              Create Workspace
            </button>
          </form>
        )}

        <div className="space-y-2 max-h-[500px] overflow-y-auto">
          {workspaces.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Create a shared doc, collaborative whiteboard, note, or file vault above.
            </p>
          ) : (
            workspaces.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setSelectedId(w.id)}
                className={`w-full text-left p-3.5 rounded-2xl border transition-colors ${
                  selectedDoc?.id === w.id
                    ? 'border-blue-500 bg-blue-600/10'
                    : 'border-slate-200 dark:border-white/10 bg-slate-100/60 dark:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {w.title}
                  </p>
                  {w.visibility === 'restricted' && <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                </div>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                  {w.docType} · v{w.version} · {w.ownerName}
                </p>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Main Collaborative Stage */}
      <div className="lg:col-span-8 space-y-6">
        {!selectedDoc ? (
          <div className="ma2-glass rounded-3xl p-12 text-center space-y-2">
            <FileText className="w-9 h-9 text-slate-400 mx-auto" />
            <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Select or Create a Workspace
            </p>
            <p className="text-xs text-slate-500">
              Collaborate live on documents, whiteboards, shared notes, files, and task boards.
            </p>
          </div>
        ) : (
          <>
            <section className="ma2-glass rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="text"
                  disabled={!canEdit}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="font-display text-xl font-bold bg-transparent text-slate-900 dark:text-white focus:outline-none border-b border-transparent focus:border-blue-500"
                />
                <div className="flex flex-wrap items-center gap-2">
                  {statusMsg && (
                    <span className="text-xs text-emerald-600 dark:text-emerald-300">
                      {statusMsg}
                    </span>
                  )}
                  {(selectedDoc.ownerUid === currentUser.uid || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => void deleteDoc(doc(db, 'workspaces', selectedDoc.id))}
                      className="p-2 rounded-xl border border-rose-500/30 text-rose-500"
                      title="Delete workspace"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {error && <p className="text-xs text-rose-500">{error}</p>}

              {selectedDoc.docType === 'whiteboard' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-100/70 dark:bg-black/30 border border-slate-200 dark:border-white/10">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['pen', 'highlighter', 'line', 'rect'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setTool(t)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize ${
                            tool === t ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                      <div className="flex items-center gap-1 ml-2">
                        {COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setStrokeColor(hex)}
                            style={{ backgroundColor: hex }}
                            className={`w-5 h-5 rounded-full border-2 ${
                              strokeColor === hex ? 'border-white ring-2 ring-blue-500' : 'border-transparent'
                            }`}
                            aria-label={`Color ${hex}`}
                          />
                        ))}
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={16}
                        value={strokeWidth}
                        onChange={(e) => setStrokeWidth(Number(e.target.value))}
                        className="w-20 ml-2"
                        title="Brush thickness"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadCanvas}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-xs"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PNG
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleClearCanvas()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-500 text-xs"
                      >
                        <Eraser className="w-3.5 h-3.5" />
                        Clear
                      </button>
                    </div>
                  </div>

                  <canvas
                    ref={canvasRef}
                    width={900}
                    height={460}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={() => void handlePointerUp()}
                    onPointerLeave={() => {
                      if (drawing) void handlePointerUp();
                    }}
                    className="w-full rounded-2xl border border-white/15 touch-none cursor-crosshair bg-[#070B14]"
                  />
                  <p className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5">
                    <PenTool className="w-3.5 h-3.5 text-blue-500" />
                    Real-time synced strokes ({strokes.length}) · Last edited by {selectedDoc.lastEditedByName}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <textarea
                    rows={10}
                    disabled={!canEdit}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    placeholder="Write collaborative notes, plans, or documents..."
                    className="w-full px-4 py-3 rounded-2xl ma2-input text-sm leading-relaxed focus:outline-none focus:border-blue-500"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-blue-500" />
                        {uploadingFile ? 'Uploading...' : 'Attach File'}
                        <input type="file" onChange={handleUploadAttachment} className="hidden" />
                      </label>
                      {selectedDoc.sharedFileUrl && (
                        <a
                          href={selectedDoc.sharedFileUrl}
                          download={selectedDoc.sharedFileName || 'workspace-file'}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-300 text-xs font-medium"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {selectedDoc.sharedFileName || 'Download Attached File'}
                        </a>
                      )}
                    </div>

                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          maxLength={120}
                          value={versionSummary}
                          onChange={(e) => setVersionSummary(e.target.value)}
                          placeholder="Version note (optional)"
                          className="px-3 py-2 rounded-xl ma2-input text-xs w-44"
                        />
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSaveDoc(false)}
                          className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-medium"
                        >
                          Sync
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSaveDoc(true)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                        >
                          <Save className="w-3.5 h-3.5" />
                          Save Version
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Task Assignments & Version History */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="ma2-glass rounded-3xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-emerald-500" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Task Assignments ({docTasks.length})
                  </h3>
                </div>

                <form onSubmit={handleAddTask} className="space-y-2">
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Assign a task..."
                    className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
                  />
                  <div className="flex gap-2">
                    <select
                      value={taskAssigneeUid}
                      onChange={(e) => setTaskAssigneeUid(e.target.value)}
                      className="flex-1 px-2.5 py-2 rounded-xl ma2-input text-xs"
                    >
                      {friends.map((f) => (
                        <option key={f.uid} value={f.uid}>
                          {f.displayName}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={taskDue}
                      onChange={(e) => setTaskDue(e.target.value)}
                      className="px-2.5 py-2 rounded-xl ma2-input text-xs"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium"
                    >
                      Assign
                    </button>
                  </div>
                </form>

                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {docTasks.map((t) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-xl border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p
                          className={`font-medium truncate ${
                            t.status === 'done'
                              ? 'line-through text-slate-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {t.title}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {t.assigneeName} {t.dueDate && `· Due ${t.dueDate}`}
                        </p>
                      </div>
                      <select
                        value={t.status}
                        onChange={(e) => {
                          void updateDoc(doc(db, 'workspace_tasks', t.id), {
                            status: e.target.value as WorkspaceTask['status'],
                            updatedAt: serverTimestamp(),
                          });
                        }}
                        className="px-2 py-1 rounded-lg ma2-input text-[11px]"
                      >
                        <option value="todo">To Do</option>
                        <option value="in_progress">Doing</option>
                        <option value="done">Done</option>
                      </select>
                    </div>
                  ))}
                </div>
              </section>

              <section className="ma2-glass rounded-3xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-violet-500" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Version History ({versions.length})
                  </h3>
                </div>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {versions.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      Click &ldquo;Save Version&rdquo; to record immutable snapshots here.
                    </p>
                  ) : (
                    versions.map((v) => (
                      <div
                        key={v.id}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                            v{v.version} · {v.summary}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {v.savedByName} · {formatRelativeTime(v.createdAt)}
                          </p>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => void handleRestoreVersion(v)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 text-[11px]"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
