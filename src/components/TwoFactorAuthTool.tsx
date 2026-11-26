import React, { useState, useEffect, useRef, useCallback } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { KeyVaultFile, Stored2FAAccount, TotpAlgorithm } from '../types/crypto';
import {
  generateTOTP,
  generateHOTP,
  verifyTOTP,
  parseOtpAuthUri,
  generateOtpAuthUri,
} from '../utils/totpUtils';
import {
  ShieldCheck,
  KeyRound,
  RefreshCw,
  Copy,
  Check,
  Plus,
  Trash2,
  FileDown,
  FileUp,
  AlertCircle,
  Lock,
  Eye,
  EyeOff,
  Edit2,
  X,
  Save,
  QrCode,
  Camera,
  CameraOff,
  ImageUp,
  FolderKey,
} from 'lucide-react';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';

const LEGACY_STORAGE_KEY = 'encryption_tools_local_2fa_accounts';

interface Props {
  vault: KeyVaultFile;
  onVaultChange: (updated: KeyVaultFile) => void;
  isVaultLockedEnabled?: boolean;
}

export const TwoFactorAuthTool: React.FC<Props> = ({
  vault,
  onVaultChange,
  isVaultLockedEnabled = false,
}) => {
  const accounts: Stored2FAAccount[] = vault.totpAccounts || [];

  const updateAccounts = useCallback(
    (updater: (prev: Stored2FAAccount[]) => Stored2FAAccount[]) => {
      const current = vault.totpAccounts || [];
      const next = updater(current);
      onVaultChange({
        ...vault,
        exportedAt: new Date().toISOString(),
        totpAccounts: next,
      });
    },
    [vault, onVaultChange]
  );

  // One-time migration from legacy unencrypted LocalStorage key into unified KeyVaultFile
  const migratedRef = useRef(false);
  useEffect(() => {
    if (migratedRef.current) return;
    migratedRef.current = true;
    try {
      const saved = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const validLegacy = parsed.filter(
          (a: any) =>
            a &&
            a.secret &&
            a.id !== 'demo-1' &&
            a.label !== 'developer@example.com'
        ) as Stored2FAAccount[];

        if (validLegacy.length > 0) {
          const existingKeys = new Set(
            (vault.totpAccounts || []).map((a) => `${a.secret}:${a.label}`)
          );
          const fresh = validLegacy.filter(
            (a) => !existingKeys.has(`${a.secret}:${a.label}`)
          );
          if (fresh.length > 0) {
            onVaultChange({
              ...vault,
              exportedAt: new Date().toISOString(),
              totpAccounts: [...fresh, ...(vault.totpAccounts || [])],
            });
          }
        }
      }
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // ignore migration errors
    }
  }, [vault, onVaultChange]);

  const [now, setNow] = useState<number>(Date.now());
  const [activeTab, setActiveTab] = useState<
    'authenticator' | 'qr-scan' | 'generator' | 'verify' | 'import-export'
  >('authenticator');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Codes map
  const [codes, setCodes] = useState<
    Record<string, { code: string; remainingSeconds: number; period: number }>
  >({});

  // New account form state
  const [newLabel, setNewLabel] = useState('');
  const [newIssuer, setNewIssuer] = useState('');
  const [newSecret, setNewSecret] = useState('');
  const [showNewSecret, setShowNewSecret] = useState(false);
  const [newType, setNewType] = useState<'totp' | 'hotp'>('totp');
  const [newAlgo, setNewAlgo] = useState<TotpAlgorithm>('SHA-1');
  const [newDigits, setNewDigits] = useState<number>(6);
  const [newPeriod, setNewPeriod] = useState<number>(30);

  // Edit account state
  const [editingAccount, setEditingAccount] = useState<Stored2FAAccount | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editIssuer, setEditIssuer] = useState('');
  const [editSecret, setEditSecret] = useState('');
  const [showEditSecret, setShowEditSecret] = useState(false);
  const [editType, setEditType] = useState<'totp' | 'hotp'>('totp');
  const [editAlgo, setEditAlgo] = useState<TotpAlgorithm>('SHA-1');
  const [editDigits, setEditDigits] = useState<number>(6);
  const [editPeriod, setEditPeriod] = useState<number>(30);
  const [editCounter, setEditCounter] = useState<number>(0);

  // QR Display modal state
  const [qrModalAccount, setQrModalAccount] = useState<Stored2FAAccount | null>(null);
  const [qrModalDataUrl, setQrModalDataUrl] = useState<string>('');

  // QR Scanner state
  const [isScanningCamera, setIsScanningCamera] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedRawText, setScannedRawText] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  // Verifier tool state
  const [verifySecret, setVerifySecret] = useState('');
  const [showVerifySecret, setShowVerifySecret] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyWindow, setVerifyWindow] = useState<number>(1);
  const [verifyResult, setVerifyResult] = useState<{
    tested: boolean;
    valid?: boolean;
    message?: string;
  }>({ tested: false });

  // URI parser tool state
  const [rawUriInput, setRawUriInput] = useState('');
  const [uriParseError, setUriParseError] = useState<string | null>(null);

  // Copy status
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Tick clock every second
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Recalculate OTP codes for all accounts
  useEffect(() => {
    let cancelled = false;

    async function updateCodes() {
      const nextCodes: Record<string, { code: string; remainingSeconds: number; period: number }> = {};
      for (const acc of accounts) {
        if (acc.type === 'totp') {
          try {
            const res = await generateTOTP(acc.secret, {
              period: acc.period,
              digits: acc.digits,
              algorithm: acc.algorithm,
              timestampMs: now,
            });
            nextCodes[acc.id] = {
              code: res.code,
              remainingSeconds: res.remainingSeconds,
              period: res.period,
            };
          } catch {
            nextCodes[acc.id] = { code: 'ERR', remainingSeconds: 0, period: 30 };
          }
        } else {
          try {
            const code = await generateHOTP(acc.secret, acc.counter, {
              digits: acc.digits,
              algorithm: acc.algorithm,
            });
            nextCodes[acc.id] = { code, remainingSeconds: 0, period: 0 };
          } catch {
            nextCodes[acc.id] = { code: 'ERR', remainingSeconds: 0, period: 0 };
          }
        }
      }
      if (!cancelled) {
        setCodes(nextCodes);
      }
    }

    updateCodes();
    return () => {
      cancelled = true;
    };
  }, [accounts, now]);

  const stopCameraScan = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsScanningCamera(false);
  }, []);

  // Stop camera if switching away from qr-scan tab or unmounting
  useEffect(() => {
    if (activeTab !== 'qr-scan') {
      stopCameraScan();
    }
  }, [activeTab, stopCameraScan]);

  useEffect(() => {
    return () => {
      stopCameraScan();
    };
  }, [stopCameraScan]);

  const addAccountFromUriString = useCallback(
    (uriText: string) => {
      const parsed = parseOtpAuthUri(uriText);
      const newAccount: Stored2FAAccount = {
        id: `2fa-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        label: parsed.label,
        issuer: parsed.issuer,
        secret: parsed.secret,
        type: parsed.type,
        algorithm: parsed.algorithm || 'SHA-1',
        digits: parsed.digits || 6,
        period: parsed.period || 30,
        counter: parsed.counter || 0,
        createdAt: new Date().toISOString(),
      };
      updateAccounts((prev) => [newAccount, ...prev]);
      const name = parsed.issuer ? `${parsed.issuer} / ${parsed.label}` : parsed.label;
      setStatusNotice(`「${name}」を暗号化保管庫へ登録しました`);
      setTimeout(() => setStatusNotice(null), 5000);
      setActiveTab('authenticator');
    },
    [updateAccounts]
  );

  const handleStartCameraScan = async () => {
    setScanError(null);
    setScannedRawText(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScanError('このブラウザ環境はカメラAPIに対応していません。QR画像ファイルから読取をご利用ください。');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setIsScanningCamera(true);

      // Wait for video element mount
      requestAnimationFrame(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.play().catch(() => {});

        const tick = () => {
          if (!streamRef.current || !videoRef.current) return;
          const v = videoRef.current;
          if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0 && v.videoHeight > 0) {
            const canvas = canvasRef.current || document.createElement('canvas');
            canvasRef.current = canvas;
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const qr = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (qr && qr.data) {
                stopCameraScan();
                try {
                  addAccountFromUriString(qr.data);
                } catch (err: any) {
                  setScannedRawText(qr.data);
                  setScanError(err.message || '有効な otpauth:// QRコードではありません');
                }
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      });
    } catch (err: any) {
      stopCameraScan();
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setScanError('カメラへのアクセスが拒否されました。ブラウザ権限を許可するか、QR画像ファイルから読取をご利用ください。');
      } else if (err?.name === 'NotFoundError') {
        setScanError('利用可能なカメラが見つかりませんでした。QR画像ファイルから読取をご利用ください。');
      } else {
        setScanError(`カメラ起動エラー: ${err?.message || '起動に失敗しました'}`);
      }
    }
  };

  const handleScanQrImageFile = (file: File) => {
    setScanError(null);
    setScannedRawText(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setScanError('画像の描画に失敗しました');
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (!qr || !qr.data) {
          setScanError('画像内から QR コードを検出できませんでした');
          return;
        }
        try {
          addAccountFromUriString(qr.data);
        } catch (err: any) {
          setScannedRawText(qr.data);
          setScanError(err.message || '有効な otpauth:// URI ではありません');
        }
      };
      img.onerror = () => {
        setScanError('画像ファイルの読み込みに失敗しました');
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleShowQrModal = async (acc: Stored2FAAccount) => {
    try {
      const uri = generateOtpAuthUri({
        type: acc.type,
        label: acc.label,
        issuer: acc.issuer,
        secret: acc.secret,
        algorithm: acc.algorithm,
        digits: acc.digits,
        period: acc.period,
        counter: acc.counter,
      });
      const url = await QRCode.toDataURL(uri, {
        width: 240,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrModalDataUrl(url);
      setQrModalAccount(acc);
    } catch (err) {
      console.error('QR generation error', err);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId(null);
    }, 2000);
  };

  const handleAddAccount = () => {
    if (!newSecret.trim()) return;
    const newAccount: Stored2FAAccount = {
      id: `2fa-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      label: newLabel.trim() || 'アカウント',
      issuer: newIssuer.trim() || undefined,
      secret: newSecret.trim().toUpperCase(),
      type: newType,
      algorithm: newAlgo,
      digits: newDigits,
      period: newPeriod,
      counter: 0,
      createdAt: new Date().toISOString(),
    };
    updateAccounts((prev) => [newAccount, ...prev]);
    setNewSecret('');
    setNewLabel('');
    setNewIssuer('');
    setActiveTab('authenticator');
  };

  const handleStartEdit = (account: Stored2FAAccount) => {
    setEditingAccount(account);
    setEditLabel(account.label);
    setEditIssuer(account.issuer || '');
    setEditSecret(account.secret);
    setShowEditSecret(false);
    setEditType(account.type);
    setEditAlgo(account.algorithm);
    setEditDigits(account.digits);
    setEditPeriod(account.period || 30);
    setEditCounter(account.counter || 0);
  };

  const handleSaveEdit = () => {
    if (!editingAccount || !editSecret.trim()) return;

    updateAccounts((prev) =>
      prev.map((a) => {
        if (a.id === editingAccount.id) {
          return {
            ...a,
            label: editLabel.trim() || 'アカウント',
            issuer: editIssuer.trim() || undefined,
            secret: editSecret.trim().toUpperCase(),
            type: editType,
            algorithm: editAlgo,
            digits: editDigits,
            period: editPeriod,
            counter: editCounter,
          };
        }
        return a;
      })
    );
    setEditingAccount(null);
  };

  const handleDeleteAccount = (id: string) => {
    updateAccounts((prev) => prev.filter((a) => a.id !== id));
    if (editingAccount?.id === id) {
      setEditingAccount(null);
    }
  };

  const handleIncrementHotpCounter = (id: string) => {
    updateAccounts((prev) =>
      prev.map((a) => (a.id === id ? { ...a, counter: a.counter + 1 } : a))
    );
  };

  const handleImportUri = () => {
    try {
      setUriParseError(null);
      addAccountFromUriString(rawUriInput);
      setRawUriInput('');
    } catch (err: any) {
      setUriParseError(err.message || 'URIの解析に失敗しました');
    }
  };

  const handleVerifyCheck = async () => {
    if (!verifySecret || !verifyCode) return;
    try {
      const res = await verifyTOTP(verifyCode, verifySecret, {
        window: verifyWindow,
        timestampMs: Date.now(),
      });
      if (res.valid) {
        const deltaVal = res.delta ?? 0;
        setVerifyResult({
          tested: true,
          valid: true,
          message:
            deltaVal === 0
              ? '認証成功: コードは現在ステップと完全に一致しています。'
              : `認証成功: 時間ドリフト ${deltaVal > 0 ? `+${deltaVal}` : deltaVal} ステップを許容して認証されました。`,
        });
      } else {
        setVerifyResult({
          tested: true,
          valid: false,
          message: '認証失敗: トークンが無効か、有効期限が切れています。シークレットキーと時刻を確認してください。',
        });
      }
    } catch (err: any) {
      setVerifyResult({
        tested: true,
        valid: false,
        message: `エラー: ${err.message || '検証処理に失敗しました'}`,
      });
    }
  };

  const handleExportJson = () => {
    const dataStr = JSON.stringify(accounts, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `local-2fa-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        const importedArray = Array.isArray(json)
          ? json
          : Array.isArray(json?.totpAccounts)
          ? json.totpAccounts
          : null;
        if (importedArray) {
          updateAccounts((prev) => {
            const existingSecrets = new Set(prev.map((p) => p.secret));
            const fresh = importedArray.filter((j: any) => j.secret && !existingSecrets.has(j.secret));
            return [...fresh, ...prev];
          });
          setActiveTab('authenticator');
        }
      } catch {
        console.error('JSON parse error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <FeatureLibraryBadge
        library="jsqr (QRスキャン) / qrcode (QR出力) / ブラウザ標準 Web Crypto API"
        hasNetwork={false}
        networkDetails="通信なし (ブラウザ内ローカル処理)"
      />

      {/* Unified Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <KeyRound className="w-5 h-5 text-indigo-400" />
          <h2 className="text-base font-bold text-slate-100">2要素認証管理</h2>
          <span
            className={`text-[11px] px-2 py-0.5 rounded border flex items-center gap-1 ${
              isVaultLockedEnabled
                ? 'bg-emerald-950/50 text-emerald-300 border-emerald-800'
                : 'bg-indigo-950/50 text-indigo-300 border-indigo-800/60'
            }`}
          >
            <FolderKey className="w-3 h-3" />
            <span>
              {isVaultLockedEnabled ? '暗号化保管庫・ロック保護中' : '鍵保管庫と統合済み'}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap rounded-lg bg-slate-900 p-0.5 border border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('authenticator')}
            className={`px-3 py-1 rounded transition-colors ${
              activeTab === 'authenticator'
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            コード一覧
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('qr-scan')}
            className={`px-3 py-1 rounded transition-colors flex items-center gap-1 ${
              activeTab === 'qr-scan'
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>QR読取</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('generator')}
            className={`px-3 py-1 rounded transition-colors ${
              activeTab === 'generator'
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            手動登録
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('verify')}
            className={`px-3 py-1 rounded transition-colors ${
              activeTab === 'verify'
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            検証
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('import-export')}
            className={`px-3 py-1 rounded transition-colors ${
              activeTab === 'import-export'
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            入出力
          </button>
        </div>
      </div>

      {statusNotice && (
        <div className="p-3 bg-emerald-950/60 border border-emerald-800 rounded-lg text-xs text-emerald-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-slate-400 hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tab: Authenticator Dashboard */}
      {activeTab === 'authenticator' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 px-1">
            <span>登録済みアカウント {accounts.length} 件</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-slate-400 tabular-nums hidden sm:inline">
                現在時刻: {new Date(now).toLocaleTimeString()}
              </span>
              <button
                onClick={() => setActiveTab('qr-scan')}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium transition-colors"
              >
                <QrCode className="w-3.5 h-3.5 text-indigo-400" />
                <span>QR読取</span>
              </button>
              <button
                onClick={() => setActiveTab('generator')}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>手動追加</span>
              </button>
            </div>
          </div>

          {accounts.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-3">
              <KeyRound className="w-10 h-10 text-slate-600 mx-auto" />
              <div className="text-sm font-semibold text-slate-300">
                2FA アカウントが登録されていません
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                カメラや画像からの QR コード読取、またはシークレットキーの手動入力で追加できます。登録データは鍵保管庫と一緒に暗号化保護・バックアップできます。
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  onClick={() => setActiveTab('qr-scan')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors"
                >
                  <Camera className="w-4 h-4" />
                  QRコードをスキャン
                </button>
                <button
                  onClick={() => setActiveTab('generator')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  手動で登録
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {accounts.map((acc) => {
                const info = codes[acc.id] || { code: '------', remainingSeconds: 0, period: 30 };
                const isHotp = acc.type === 'hotp';
                const percent = isHotp
                  ? 100
                  : Math.max(0, Math.min(100, (info.remainingSeconds / (acc.period || 30)) * 100));

                return (
                  <div
                    key={acc.id}
                    className="bg-slate-900 border border-slate-800 hover:border-slate-700/80 rounded-xl p-4 transition-all shadow-sm space-y-3"
                  >
                    {/* Header info */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        {acc.issuer && (
                          <div className="text-xs font-semibold text-indigo-400 truncate">
                            {acc.issuer}
                          </div>
                        )}
                        <div className="text-sm font-bold text-slate-200 truncate">
                          {acc.label}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => handleShowQrModal(acc)}
                          className="p-1 rounded text-slate-500 hover:text-emerald-300 hover:bg-slate-800 transition-colors"
                          title="QRコードを表示"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleStartEdit(acc)}
                          className="p-1 rounded text-slate-500 hover:text-indigo-300 hover:bg-slate-800 transition-colors"
                          title="アカウントを編集"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteAccount(acc.id)}
                          className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition-colors"
                          title="アカウントを削除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* OTP Display */}
                    <div className="bg-slate-950/80 border border-slate-800/80 rounded-lg p-3 flex items-center justify-between">
                      <div className="space-y-0.5">
                        <div className="text-2xl font-mono font-bold tracking-widest text-slate-100 tabular-nums">
                          {info.code.length === 6
                            ? `${info.code.slice(0, 3)} ${info.code.slice(3)}`
                            : info.code}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          {acc.algorithm} · {acc.digits}桁 {isHotp ? `· カウンタ: ${acc.counter}` : `· ${acc.period}秒周期`}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isHotp ? (
                          <button
                            onClick={() => handleIncrementHotpCounter(acc.id)}
                            className="p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
                            title="カウンタを進めて次を生成"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                        ) : (
                          <div className="relative w-8 h-8 flex items-center justify-center">
                            <svg className="w-8 h-8 transform -rotate-90">
                              <circle
                                cx="16"
                                cy="16"
                                r="12"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                className="text-slate-800"
                                fill="transparent"
                              />
                              <circle
                                cx="16"
                                cy="16"
                                r="12"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                className={`transition-all duration-300 ${
                                  info.remainingSeconds <= 5
                                    ? 'text-rose-500'
                                    : info.remainingSeconds <= 10
                                    ? 'text-amber-500'
                                    : 'text-emerald-500'
                                }`}
                                fill="transparent"
                                strokeDasharray={75.4}
                                strokeDashoffset={75.4 - (75.4 * percent) / 100}
                                strokeLinecap="round"
                              />
                            </svg>
                            <span className="absolute text-[10px] font-mono tabular-nums font-semibold text-slate-300">
                              {info.remainingSeconds}
                            </span>
                          </div>
                        )}

                        <button
                          onClick={() => handleCopy(info.code, acc.id)}
                          className="p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
                          title="コードをコピー"
                        >
                          {copiedId === acc.id ? (
                            <Check className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab: QR Scan (Camera & Image File) */}
      {activeTab === 'qr-scan' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          {/* Camera Scanner */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Camera className="w-4 h-4 text-indigo-400" />
                カメラで QR スキャン
              </h3>
              {isScanningCamera && (
                <button
                  type="button"
                  onClick={stopCameraScan}
                  className="px-2.5 py-1 rounded bg-rose-950/70 hover:bg-rose-900/70 border border-rose-800 text-rose-200 flex items-center gap-1"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  <span>停止</span>
                </button>
              )}
            </div>

            {!isScanningCamera ? (
              <div className="border border-dashed border-slate-700 rounded-xl p-8 text-center space-y-3 bg-slate-950/50">
                <Camera className="w-10 h-10 text-slate-500 mx-auto" />
                <p className="text-slate-400">
                  Web カメラで画面上の 2FA QR コードをローカル解析し、otpauth URI を即座に登録します。
                </p>
                <button
                  type="button"
                  onClick={handleStartCameraScan}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors shadow-sm"
                >
                  <Camera className="w-4 h-4" />
                  <span>カメラを起動してスキャン</span>
                </button>
              </div>
            ) : (
              <div className="relative rounded-xl overflow-hidden bg-black border border-slate-700 aspect-video flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-44 h-44 border-2 border-indigo-400/90 rounded-lg shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
                </div>
              </div>
            )}

            {scanError && (
              <div className="p-3 bg-rose-950/60 border border-rose-800 rounded-lg text-rose-200 space-y-1">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{scanError}</span>
                </div>
                {scannedRawText && (
                  <pre className="text-[11px] font-mono text-slate-300 bg-slate-950 p-2 rounded border border-slate-800 overflow-x-auto">
                    {scannedRawText}
                  </pre>
                )}
              </div>
            )}
          </div>

          {/* Image File Scanner */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <ImageUp className="w-4 h-4 text-emerald-400" />
              QR 画像ファイルから読取
            </h3>
            <p className="text-slate-400">
              カメラを使わずに、保存済みの QR コード画像ファイル（PNG / JPG / WebP）を選択して読み取ります。
            </p>

            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) handleScanQrImageFile(file);
              }}
              className="block border-2 border-dashed border-slate-700 hover:border-indigo-500/80 bg-slate-950/60 hover:bg-slate-950 rounded-xl p-8 text-center cursor-pointer transition-colors space-y-2"
            >
              <ImageUp className="w-10 h-10 text-emerald-400 mx-auto" />
              <div className="text-sm font-medium text-slate-200">
                QR 画像を選択またはドロップ
              </div>
              <div className="text-[11px] text-slate-500">
                画像は外部へ送信されず、ブラウザ内のみでデコードされます
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleScanQrImageFile(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>
        </div>
      )}

      {/* QR Display Modal */}
      {qrModalAccount && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-sm w-full p-5 space-y-4 shadow-2xl text-center">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <QrCode className="w-4 h-4 text-emerald-400" />
                <span>2FA 移行用 QR コード</span>
              </h3>
              <button
                type="button"
                onClick={() => setQrModalAccount(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1">
              {qrModalAccount.issuer && (
                <div className="text-xs font-semibold text-indigo-400">{qrModalAccount.issuer}</div>
              )}
              <div className="text-sm font-bold text-slate-100">{qrModalAccount.label}</div>
            </div>
            {qrModalDataUrl && (
              <div className="bg-white p-3 rounded-xl inline-block mx-auto">
                <img src={qrModalDataUrl} alt="2FA QR Code" className="w-48 h-48" />
              </div>
            )}
            <p className="text-[11px] text-slate-400">
              他の認証アプリで読み取るか、保管用として扱ってください。シークレット情報が含まれます。
            </p>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingAccount && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-slate-100 flex items-center gap-2 text-sm">
                <Edit2 className="w-4 h-4 text-indigo-400" />
                <span>アカウント情報の編集</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="text-slate-500 hover:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">サービス名</label>
                <input
                  type="text"
                  value={editIssuer}
                  onChange={(e) => setEditIssuer(e.target.value)}
                  placeholder="例: GitHub, Google, AWS"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">アカウント名</label>
                <input
                  type="text"
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  placeholder="ユーザー名 または メールアドレス"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-400">シークレットキー Base32</label>
                  <button
                    type="button"
                    onClick={() => setShowEditSecret(!showEditSecret)}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    {showEditSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showEditSecret ? '隠す' : '表示'}</span>
                  </button>
                </div>
                <input
                  type={showEditSecret ? 'text' : 'password'}
                  value={editSecret}
                  onChange={(e) => setEditSecret(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500 font-mono text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">認証タイプ</label>
                  <select
                    value={editType}
                    onChange={(e) => setEditType(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="totp">TOTP 時間同期</option>
                    <option value="hotp">HOTP カウンタ同期</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">アルゴリズム</label>
                  <select
                    value={editAlgo}
                    onChange={(e) => setEditAlgo(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="SHA-1">SHA-1</option>
                    <option value="SHA-256">SHA-256</option>
                    <option value="SHA-512">SHA-512</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">桁数</label>
                  <select
                    value={editDigits}
                    onChange={(e) => setEditDigits(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value={6}>6桁</option>
                    <option value={8}>8桁</option>
                  </select>
                </div>
                {editType === 'totp' ? (
                  <div>
                    <label className="block text-slate-400 mb-1">更新周期 秒</label>
                    <input
                      type="number"
                      value={editPeriod}
                      onChange={(e) => setEditPeriod(Number(e.target.value) || 30)}
                      min={10}
                      max={120}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-slate-400 mb-1">カウンタ値</label>
                    <input
                      type="number"
                      value={editCounter}
                      onChange={(e) => setEditCounter(Number(e.target.value) || 0)}
                      min={0}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="flex-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={!editSecret.trim()}
                className="flex-1 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center justify-center gap-1 shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>変更を保存</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Generator & New Account */}
      {activeTab === 'generator' && (
        <div className="max-w-2xl mx-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                <Plus className="w-4 h-4 text-indigo-400" />
                2FA アカウントの手動追加
              </h3>
              <p className="text-xs text-slate-400">
                外部サービスの2段階認証設定画面に表示されたシークレットキーを入力して登録します。
              </p>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">サービス名</label>
                <input
                  type="text"
                  value={newIssuer}
                  onChange={(e) => setNewIssuer(e.target.value)}
                  placeholder="例: GitHub, AWS, Google"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">アカウント名</label>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="ユーザー名 または メールアドレス"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500 font-medium"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-400">シークレットキー Base32</label>
                  <button
                    type="button"
                    onClick={() => setShowNewSecret(!showNewSecret)}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    {showNewSecret ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>隠す</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>表示</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showNewSecret ? 'text' : 'password'}
                    value={newSecret}
                    onChange={(e) => setNewSecret(e.target.value.toUpperCase())}
                    placeholder="Base32シークレットキーを入力"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500 font-mono text-xs pr-10"
                  />
                  <div className="absolute right-3 top-2.5 text-slate-500">
                    <Lock className="w-4 h-4" />
                  </div>
                </div>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  RFC 4648 Base32規格 A-Z, 2-7
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-slate-400 mb-1">認証タイプ</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="totp">TOTP 時間同期 30秒</option>
                    <option value="hotp">HOTP カウンタ同期</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">ハッシュアルゴリズム</label>
                  <select
                    value={newAlgo}
                    onChange={(e) => setNewAlgo(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="SHA-1">SHA-1</option>
                    <option value="SHA-256">SHA-256</option>
                    <option value="SHA-512">SHA-512</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">桁数</label>
                  <select
                    value={newDigits}
                    onChange={(e) => setNewDigits(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value={6}>6桁</option>
                    <option value={8}>8桁</option>
                  </select>
                </div>

                {newType === 'totp' && (
                  <div>
                    <label className="block text-slate-400 mb-1">更新周期 秒</label>
                    <input
                      type="number"
                      value={newPeriod}
                      onChange={(e) => setNewPeriod(Number(e.target.value) || 30)}
                      min={10}
                      max={120}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>

              <div className="pt-2">
                <button
                  onClick={handleAddAccount}
                  disabled={!newSecret.trim()}
                  className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-medium text-xs transition-colors shadow-sm"
                >
                  暗号化保管庫に追加
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Verifier */}
      {activeTab === 'verify' && (
        <div className="max-w-2xl mx-auto bg-slate-900 border border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              2FA トークン検証
            </h3>
            <p className="text-xs text-slate-400">
              ワンタイムトークンの妥当性と時刻同期許容幅をローカルで検証します。
            </p>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-400">検証用シークレットキー Base32</label>
                <button
                  type="button"
                  onClick={() => setShowVerifySecret(!showVerifySecret)}
                  className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {showVerifySecret ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>隠す</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      <span>表示</span>
                    </>
                  )}
                </button>
              </div>
              <div className="relative">
                <input
                  type={showVerifySecret ? 'text' : 'password'}
                  value={verifySecret}
                  onChange={(e) => setVerifySecret(e.target.value.toUpperCase())}
                  placeholder="Base32シークレットキーを入力"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500 font-mono pr-10"
                />
                <div className="absolute right-3 top-2.5 text-slate-500">
                  <Lock className="w-4 h-4" />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-400 mb-1">ワンタイムパスワード</label>
                <input
                  type="text"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="例: 123456"
                  maxLength={8}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono text-lg tracking-widest"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">時刻ドリフト許容ステップ</label>
                <select
                  value={verifyWindow}
                  onChange={(e) => setVerifyWindow(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500 h-[42px]"
                >
                  <option value={0}>0ステップ 完全一致のみ</option>
                  <option value={1}>1ステップ 前後30秒許容</option>
                  <option value={2}>2ステップ 前後60秒許容</option>
                </select>
              </div>
            </div>

            <button
              onClick={handleVerifyCheck}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition-colors shadow-sm"
            >
              トークンを検証する
            </button>

            {verifyResult.tested && (
              <div
                className={`p-4 rounded-xl border transition-all ${
                  verifyResult.valid
                    ? 'bg-emerald-950/40 border-emerald-800/80 text-emerald-200'
                    : 'bg-rose-950/40 border-rose-800/80 text-rose-200'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {verifyResult.valid ? (
                    <Check className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-sm font-bold">
                      {verifyResult.valid ? '検証成功' : '検証失敗'}
                    </div>
                    <p className="text-xs mt-1 text-slate-300">{verifyResult.message}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab: Import & Export */}
      {activeTab === 'import-export' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* URI Import */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <FileUp className="w-4 h-4 text-indigo-400" />
              otpauth URI のインポート
            </h3>
            <p className="text-xs text-slate-400">
              otpauth:// URI 文字列を貼り付けてアカウントを登録します。
            </p>

            <div className="space-y-3 text-xs">
              <textarea
                value={rawUriInput}
                onChange={(e) => setRawUriInput(e.target.value)}
                rows={4}
                placeholder="otpauth://totp/サービス名:ユーザー名?secret=...&issuer=..."
                className="w-full p-3 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-indigo-500 font-mono text-xs"
              />

              {uriParseError && (
                <div className="p-3 rounded bg-rose-950/50 border border-rose-800 text-rose-300 text-xs">
                  {uriParseError}
                </div>
              )}

              <button
                onClick={handleImportUri}
                disabled={!rawUriInput.trim()}
                className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium text-xs transition-colors"
              >
                URI を解析してアカウントを追加
              </button>
            </div>
          </div>

          {/* Backup & JSON */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 flex flex-col justify-between">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <FileDown className="w-4 h-4 text-emerald-400" />
                2FA バックアップと復元
              </h3>
              <p className="text-xs text-slate-400">
                2FA データは暗号化鍵保管庫と統合されており、鍵保管庫の .encvault バックアップにも自動保存されます。単体 JSON としての入出力も可能です。
              </p>

              <div className="pt-2 space-y-3">
                <button
                  onClick={handleExportJson}
                  className="w-full py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors"
                >
                  <FileDown className="w-4 h-4 text-emerald-400" />
                  2FA 単体 JSON をダウンロード
                </button>

                <div>
                  <label className="w-full py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors">
                    <FileUp className="w-4 h-4 text-indigo-400" />
                    JSON から 2FA を復元
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportJsonFile}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="text-[11px] text-slate-500 font-mono">
              暗号化バックアップが必要な場合は「暗号化鍵保管庫」のエクスポート (.encvault) をご利用ください。
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
