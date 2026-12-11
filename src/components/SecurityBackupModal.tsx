import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { computeSingleKeyFingerprint } from '../lib/e2eeCrypto';

interface SecurityBackupModalProps {
  open: boolean;
  onClose: () => void;
  hasLocalKey: boolean;
  hasCloudBackup: boolean;
  publicKeyJwk: JsonWebKey | null;
  mustRestore?: boolean;
  onCreateBackup: (passphrase: string) => Promise<void>;
  onRestoreBackup: (passphrase: string) => Promise<void>;
  onResetAndRegenerateKey: () => Promise<void>;
}

export function SecurityBackupModal({
  open,
  onClose,
  hasLocalKey,
  hasCloudBackup,
  publicKeyJwk,
  mustRestore = false,
  onCreateBackup,
  onRestoreBackup,
  onResetAndRegenerateKey,
}: SecurityBackupModalProps) {
  const [mode, setMode] = useState<'backup' | 'restore'>(
    !hasLocalKey && hasCloudBackup ? 'restore' : 'backup',
  );
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [myFingerprint, setMyFingerprint] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(!hasLocalKey && hasCloudBackup ? 'restore' : 'backup');
    setPassphrase('');
    setConfirmPassphrase('');
    setErrorMsg('');
    setStatusMsg('');
    setConfirmReset(false);
  }, [open, hasLocalKey, hasCloudBackup]);

  useEffect(() => {
    if (!publicKeyJwk) {
      setMyFingerprint('');
      return;
    }
    let active = true;
    void computeSingleKeyFingerprint(publicKeyJwk)
      .then((fp) => {
        if (active) setMyFingerprint(fp);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [publicKeyJwk]);

  if (!open) return null;

  const handleBackupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    if (passphrase.length < 6) {
      setErrorMsg('Security Passphrase must be at least 6 characters.');
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setErrorMsg('Passphrases do not match.');
      return;
    }

    setBusy(true);
    try {
      await onCreateBackup(passphrase);
      setPassphrase('');
      setConfirmPassphrase('');
      setStatusMsg(
        'Private key encrypted locally (PBKDF2 600,000 iterations + AES-256-GCM) and backed up securely.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create encrypted backup.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    if (!passphrase) {
      setErrorMsg('Enter your Security Passphrase to decrypt your backup.');
      return;
    }

    setBusy(true);
    try {
      await onRestoreBackup(passphrase);
      setPassphrase('');
      setStatusMsg('Encryption key decrypted locally and saved to this device.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Wrong Security Passphrase. Unable to decrypt key backup.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await onResetAndRegenerateKey();
      setConfirmReset(false);
      setMode('backup');
      setStatusMsg(
        'Generated a fresh ECDH P-256 identity key pair on this device. Set a new backup passphrase above.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to regenerate encryption key.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={mustRestore ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="security-backup-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600/20 to-violet-600/20 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-sky-400 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="security-backup-title"
                className="font-display text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                Security &amp; Key Backup
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                ECDH P-256 identity key · PBKDF2-SHA256 (600k) · AES-256-GCM
              </p>
            </div>
          </div>
          {!mustRestore && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-6 space-y-5 max-h-[82dvh] overflow-y-auto">
          {/* Status Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-1">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                This Device (IndexedDB)
              </p>
              <p
                className={`text-xs font-semibold flex items-center gap-1.5 ${
                  hasLocalKey
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-300'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                {hasLocalKey ? 'Private Key Active' : 'No Local Key Found'}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-1">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Encrypted Cloud Backup
              </p>
              <p
                className={`text-xs font-semibold flex items-center gap-1.5 ${
                  hasCloudBackup
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                {hasCloudBackup ? 'Backed Up (Encrypted)' : 'Not Backed Up Yet'}
              </p>
            </div>
          </div>

          {myFingerprint && (
            <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/30 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Your Public Key ID</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-sky-300 tabular-nums">
                {myFingerprint}
              </span>
            </div>
          )}

          {statusMsg && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Mode Selector */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-black/40 border border-slate-300/60 dark:border-white/10">
            <button
              type="button"
              disabled={!hasLocalKey}
              onClick={() => {
                setMode('backup');
                setErrorMsg('');
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-40 ${
                mode === 'backup'
                  ? 'bg-white dark:bg-[#16203B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <CloudUpload className="w-3.5 h-3.5" />
              {hasCloudBackup ? 'Update Cloud Backup' : 'Back Up Key'}
            </button>
            <button
              type="button"
              disabled={!hasCloudBackup}
              onClick={() => {
                setMode('restore');
                setErrorMsg('');
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-40 ${
                mode === 'restore'
                  ? 'bg-white dark:bg-[#16203B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              Restore on Device
            </button>
          </div>

          {mode === 'backup' && hasLocalKey && (
            <form onSubmit={handleBackupSubmit} className="space-y-3.5">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Create a Security Passphrase (minimum 6 characters). Your browser derives an
                AES-256-GCM key locally via PBKDF2 (600,000 iterations) so only encrypted ciphertext
                is stored in Cloud Firestore.
              </p>

              <div className="space-y-2.5">
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    minLength={6}
                    required
                    placeholder="Security Passphrase (6+ characters)"
                    className="w-full px-3.5 py-2.5 pr-11 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Hide passphrase' : 'Show passphrase'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <input
                  type={showPass ? 'text' : 'password'}
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  minLength={6}
                  required
                  placeholder="Confirm Security Passphrase"
                  className="w-full px-3.5 py-2.5 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Encrypting Key Locally (600k PBKDF2)...
                  </>
                ) : (
                  <>
                    <CloudUpload className="w-4 h-4" />
                    {hasCloudBackup ? 'Re-Encrypt & Save Backup' : 'Encrypt & Back Up Private Key'}
                  </>
                )}
              </button>
            </form>
          )}

          {mode === 'restore' && hasCloudBackup && (
            <form onSubmit={handleRestoreSubmit} className="space-y-3.5">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                An encrypted key backup was found on your account. Enter your Security Passphrase to
                decrypt your private key locally and save it to this browser&apos;s IndexedDB.
              </p>

              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  required
                  placeholder="Enter your Security Passphrase"
                  className="w-full px-3.5 py-2.5 pr-11 rounded-xl ma2-input text-sm focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Hide passphrase' : 'Show passphrase'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Deriving Key &amp; Decrypting Backup...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Restore Private Key to This Device
                  </>
                )}
              </button>
            </form>
          )}

          {/* Key Reset Escape Hatch (for forgotten passphrase on new device) */}
          <div className="pt-3 border-t border-slate-200 dark:border-white/10">
            {!confirmReset ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmReset(true)}
                className="text-xs text-slate-500 hover:text-rose-500 dark:text-slate-400 dark:hover:text-rose-400 inline-flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Forgot passphrase or need a fresh key pair?
              </button>
            ) : (
              <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-3.5 space-y-2.5">
                <p className="text-xs text-rose-700 dark:text-rose-200 leading-relaxed">
                  <strong>Warning:</strong> Generating a new ECDH key pair replaces your public key.
                  Older messages encrypted with your previous key will show as &ldquo;Encrypted with
                  an older key&rdquo;.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRegenerate()}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                  >
                    Generate New Key Pair
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
