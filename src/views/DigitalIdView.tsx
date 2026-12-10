import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  Printer,
  QrCode,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type { Profile } from '../types/ma2';
import { CustomAvatar, getFrameClass } from '../components/CustomAvatar';
import { MemberAvatar } from '../components/MemberAvatar';

interface DigitalIdViewProps {
  currentUser: Profile;
  friends: Profile[];
}

export function formatMemberCode(uid: string): string {
  return `MA2-${uid.slice(0, 8).toUpperCase()}`;
}

export function DigitalIdView({ currentUser, friends }: DigitalIdViewProps) {
  const [selectedUid, setSelectedUid] = useState(currentUser.uid);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const directory = useMemo(() => {
    const map = new Map<string, Profile>();
    map.set(currentUser.uid, currentUser);
    for (const f of friends) map.set(f.uid, f);
    return Array.from(map.values());
  }, [currentUser, friends]);

  const activeMember = useMemo(
    () => directory.find((m) => m.uid === selectedUid) || currentUser,
    [directory, selectedUid, currentUser],
  );

  const memberCode = formatMemberCode(activeMember.uid);
  const joinedLabel = activeMember.joinedAt
    ? new Date(activeMember.joinedAt.toMillis()).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : 'Founding Circle';

  // Generate QR containing strictly non-sensitive public circle verification metadata
  useEffect(() => {
    let active = true;
    const payload = JSON.stringify({
      issuer: 'MA2-PRIVATE-CIRCLE',
      memberCode,
      username: activeMember.username,
      status: activeMember.status,
      role: activeMember.role,
    });
    QRCode.toDataURL(payload, {
      width: 240,
      margin: 1,
      color: { dark: '#05070D', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [memberCode, activeMember.username, activeMember.status, activeMember.role]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(memberCode);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadCard = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 560;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 960, 560);
    grad.addColorStop(0, '#070B16');
    grad.addColorStop(0.55, '#111C3A');
    grad.addColorStop(1, '#1E1B4B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 960, 560);

    ctx.strokeStyle = 'rgba(96, 165, 250, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, 912, 512);

    ctx.fillStyle = '#93C5FD';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('MA² DIGITAL IDENTITY PASS • ONLY US. OUR OWN WORLD.', 56, 78);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(activeMember.displayName, 56, 165);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '24px monospace';
    ctx.fillText(`@${activeMember.username}`, 56, 208);

    ctx.fillStyle = '#60A5FA';
    ctx.font = 'bold 30px monospace';
    ctx.fillText(`ID: ${memberCode}`, 56, 290);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '20px sans-serif';
    ctx.fillText(`Status: ${activeMember.status.toUpperCase()} (${activeMember.role})`, 56, 350);
    ctx.fillText(`Joined: ${joinedLabel}`, 56, 388);
    if (activeMember.customBadge) {
      ctx.fillText(`Badge: ${activeMember.customBadge}`, 56, 426);
    }

    const triggerDownload = () => {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `${memberCode}-digital-id.png`;
      a.click();
    };

    if (qrDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(670, 150, 220, 220);
        ctx.drawImage(img, 682, 162, 196, 196);
        triggerDownload();
      };
      img.src = qrDataUrl;
    } else {
      triggerDownload();
    }
  };

  return (
    <div className="space-y-6">
      {/* Visible Circle Member Directory Selector so every member ID is visible to everyone */}
      <section className="ma2-glass rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-500" />
              MA² Circle Digital IDs
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every approved member’s MA² Member ID and public verification pass are visible to the circle.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {directory.length} verified passes
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {directory.map((member) => {
            const selected = member.uid === activeMember.uid;
            const code = formatMemberCode(member.uid);
            return (
              <button
                key={member.uid}
                type="button"
                onClick={() => setSelectedUid(member.uid)}
                className={`px-3 py-2 rounded-2xl border text-left transition-all flex items-center gap-2.5 ${
                  selected
                    ? 'bg-blue-600/15 border-blue-500/50 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.03] text-slate-700 dark:text-slate-300'
                }`}
              >
                <MemberAvatar
                  src={member.avatarUrl}
                  name={member.displayName}
                  size="xs"
                  isOnline={member.isOnline}
                  showPresence
                />
                <div>
                  <p className="text-xs font-semibold leading-tight">{member.displayName}</p>
                  <p className="text-[10px] font-mono text-blue-600 dark:text-blue-400">{code}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Interactive 3D Holographic Digital ID Card */}
      <div className="flex flex-col items-center gap-5">
        <div
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const px = (e.clientX - rect.left) / rect.width - 0.5;
            const py = (e.clientY - rect.top) / rect.height - 0.5;
            setTilt({ rx: -py * 10, ry: px * 12 });
          }}
          onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
          style={{
            transform: `perspective(1100px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          }}
          className={`w-full max-w-2xl rounded-[28px] p-6 sm:p-8 bg-gradient-to-br from-[#070C1B] via-[#0F1B3D] to-[#1A133B] text-white border border-blue-400/35 shadow-[0_24px_80px_-20px_rgba(37,99,235,0.5)] transition-transform duration-150 ${getFrameClass(
            activeMember.activeFrame,
          )}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-white/15">
            <div className="flex items-center gap-2.5">
              <QrCode className="w-5 h-5 text-blue-400" />
              <div>
                <p className="font-display text-sm font-bold tracking-wide">MA² DIGITAL IDENTITY</p>
                <p className="text-[10px] font-mono uppercase tracking-widest text-blue-300/80">
                  Only Us. Our Own World.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
              <ShieldCheck className="w-3.5 h-3.5" />
              {activeMember.status} • {activeMember.role}
            </span>
          </div>

          <div className="py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4 min-w-0">
              {activeMember.avatarUrl ? (
                <MemberAvatar
                  src={activeMember.avatarUrl}
                  name={activeMember.displayName}
                  size="lg"
                  isOnline={activeMember.isOnline}
                  showPresence
                />
              ) : (
                <CustomAvatar
                  config={activeMember.avatarConfig}
                  size={84}
                  frameId={activeMember.activeFrame}
                />
              )}
              <div className="min-w-0 space-y-1">
                <h3 className="font-display text-2xl font-bold truncate">
                  {activeMember.displayName}
                </h3>
                <p className="font-mono text-sm text-blue-300">@{activeMember.username}</p>
                {activeMember.customBadge && (
                  <p className="inline-flex items-center gap-1 text-xs text-amber-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    {activeMember.customBadge}
                  </p>
                )}
              </div>
            </div>

            {qrDataUrl && (
              <div className="p-2.5 rounded-2xl bg-white shadow-lg shrink-0">
                <img
                  src={qrDataUrl}
                  alt={`Verification QR for ${activeMember.displayName}`}
                  className="w-28 h-28"
                />
              </div>
            )}
          </div>

          <div className="pt-5 border-t border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <p className="text-[10px] font-mono uppercase text-slate-400">MA² Member ID</p>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="font-mono text-sm font-bold text-cyan-300">{memberCode}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="p-1 rounded hover:bg-white/10 text-slate-300"
                  aria-label="Copy Member ID"
                >
                  {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-mono uppercase text-slate-400">Joined Circle</p>
              <p className="font-mono text-sm text-white mt-0.5">{joinedLabel}</p>
            </div>
            <div>
              <p className="text-[10px] font-mono uppercase text-slate-400">QR Security Scope</p>
              <p className="text-xs text-slate-300 mt-0.5">Public identity only (no credentials)</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={handleDownloadCard}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Download Digital ID PNG
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-white/5 text-slate-800 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-2"
          >
            <Printer className="w-4 h-4" />
            Print Pass
          </button>
        </div>
      </div>
    </div>
  );
}
