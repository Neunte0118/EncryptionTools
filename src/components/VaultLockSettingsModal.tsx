import React, { useState } from 'react';
import { KeyVaultFile } from '../types/crypto';
import {
  VaultLockMeta,
  isWebAuthnSupported,
  enableVaultLockWithPassword,
  registerPasskeyForVault,
  removePasskeyFromVault,
  changeMasterPassword,
  updateAutoLockMinutes,
  disableVaultLock,
} from '../utils/vaultLock';
import {
  Lock,
  Unlock,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  Trash2,
  X,
  Eye,
  EyeOff,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Plus,
} from 'lucide-react';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  vault: KeyVaultFile;
  lockMeta: VaultLockMeta | null;
  activeVek: CryptoKey | null;
  onLockEnabled: (vek: CryptoKey, meta: VaultLockMeta) => void;
  onMetaUpdated: (meta: VaultLockMeta | null) => void;
  onLockNow: () => void;
}

export const VaultLockSettingsModal: React.FC<Props> = ({
  isOpen,
  onClose,
  vault,
  lockMeta,
  activeVek,
  onLockEnabled,
  onMetaUpdated,
  onLockNow,
}) => {
  const [masterPassword, setMasterPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(lockMeta?.autoLockMinutes ?? 15);
  const [passkeyLabel, setPasskeyLabel] = useState('この端末のパスキー');

  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  if (!isOpen) return null;

  const webAuthnAvailable = isWebAuthnSupported();

  const handleEnableLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMsg('');

    if (masterPassword.length < 8) {
      setError('マスターパスワードは8文字以上で入力してください');
      return;
    }
    if (masterPassword !== confirmPassword) {
      setError('確認用パスワードが一致しません');
      return;
    }

    setIsBusy(true);
    try {
      const { vek, meta } = await enableVaultLockWithPassword(vault, masterPassword, autoLockMinutes);
      setMasterPassword('');
      setConfirmPassword('');
      onLockEnabled(vek, meta);
      setStatusMsg('保管庫ロックを有効化しました。続いてパスキーを追加登録できます。');
    } catch (err: any) {
      setError(err.message || '有効化に失敗しました');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRegisterPasskey = async () => {
    if (!activeVek) return;
    setError('');
    setStatusMsg('');
    setIsBusy(true);
    try {
      const { meta, prfSupported } = await registerPasskeyForVault(activeVek, passkeyLabel);
      onMetaUpdated(meta);
      setPasskeyLabel('追加パスキー');
      if (prfSupported) {
        setStatusMsg('PRF鍵導出対応のパスキーを登録しました。次回からパスキー単体でロック解除できます。');
      } else {
        setStatusMsg('パスキーを登録しましたが、この認証器は PRF 拡張未対応のためロック解除にはマスターパスワードが必要です。');
      }
    } catch (err: any) {
      setError(err.message || 'パスキーの登録に失敗しました');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRemovePasskey = (id: string) => {
    const updated = removePasskeyFromVault(id);
    onMetaUpdated(updated);
    setStatusMsg('パスキーを削除しました');
  };

  const handleAutoLockChange = (minutes: number) => {
    setAutoLockMinutes(minutes);
    if (lockMeta?.enabled) {
      const updated = updateAutoLockMinutes(minutes);
      onMetaUpdated(updated);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVek) return;
    setError('');
    setStatusMsg('');

    if (newPassword.length < 8) {
      setError('新しいマスターパスワードは8文字以上で入力してください');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('確認用パスワードが一致しません');
      return;
    }

    setIsBusy(true);
    try {
      const updated = await changeMasterPassword(activeVek, newPassword);
      setNewPassword('');
      setConfirmNewPassword('');
      onMetaUpdated(updated);
      setStatusMsg('マスターパスワードを更新しました');
    } catch (err: any) {
      setError(err.message || 'パスワード変更に失敗しました');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisableLock = () => {
    if (!window.confirm('保管庫ロックを解除すると、ブラウザ内の鍵と2FAデータは暗号化なしで保存されます。続けますか？')) {
      return;
    }
    disableVaultLock(vault);
    onMetaUpdated(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-xl w-full p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-950/80 text-indigo-400 border border-indigo-800/60 flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                保管庫ロック・パスキー設定
              </h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 text-xs bg-rose-950/80 border border-rose-800 text-rose-200 rounded-lg flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {statusMsg && (
          <div className="p-3 text-xs bg-emerald-950/80 border border-emerald-800 text-emerald-200 rounded-lg flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
            <span>{statusMsg}</span>
          </div>
        )}

        {!lockMeta?.enabled ? (
          <form onSubmit={handleEnableLock} className="space-y-4 text-xs">
            <div className="p-3 bg-indigo-950/30 border border-indigo-900/60 rounded-lg text-indigo-200 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <p>
                  有効化すると、保管庫内の暗号鍵と2FAシークレットを AES-256-GCM で暗号化してブラウザに保存します。
                </p>
                <p className="text-indigo-300/80">
                  先にマスターパスワードを設定してから、WebAuthn パスキーを追加できます。
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-300 mb-1">
                  マスターパスワード <span className="text-red-400">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={masterPassword}
                    onChange={(e) => setMasterPassword(e.target.value)}
                    placeholder="8文字以上"
                    required
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 pr-8 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-300 mb-1">
                  パスワード再入力 <span className="text-red-400">*</span>
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="同じパスワードを入力"
                  required
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                自動ロック待機時間
              </label>
              <select
                value={autoLockMinutes}
                onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value={5}>5分無操作でロック</option>
                <option value={15}>15分無操作でロック</option>
                <option value={30}>30分無操作でロック</option>
                <option value={0}>自動ロックなし</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold rounded-lg text-xs flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <Lock className="w-4 h-4" />
              <span>保管庫ロックを有効化</span>
            </button>
          </form>
        ) : (
          <div className="space-y-5 text-xs">
            {/* Active Banner & Lock Now */}
            <div className="p-3 bg-emerald-950/40 border border-emerald-800/70 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-emerald-200">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-semibold">AES-256-GCM 保管庫暗号化保護が有効です</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLockNow();
                }}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-md font-medium flex items-center justify-center gap-1.5 transition-colors shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>今すぐロック</span>
              </button>
            </div>

            {/* Auto-lock setting */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3.5 flex items-center justify-between gap-3">
              <span className="text-slate-300 font-medium flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                自動ロック
              </span>
              <select
                value={lockMeta.autoLockMinutes}
                onChange={(e) => handleAutoLockChange(Number(e.target.value))}
                className="bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value={5}>5分</option>
                <option value={15}>15分</option>
                <option value={30}>30分</option>
                <option value={0}>オフ</option>
              </select>
            </div>

            {/* Passkey Section */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Fingerprint className="w-4 h-4 text-indigo-400" />
                  WebAuthn パスキー登録 ({lockMeta.passkeys.length})
                </span>
                {!webAuthnAvailable && (
                  <span className="text-[11px] text-amber-400">ブラウザ非対応</span>
                )}
              </div>

              {webAuthnAvailable && (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={passkeyLabel}
                    onChange={(e) => setPasskeyLabel(e.target.value)}
                    placeholder="パスキー名"
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleRegisterPasskey}
                    disabled={isBusy || !activeVek}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>パスキーを登録</span>
                  </button>
                </div>
              )}

              {lockMeta.passkeys.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {lockMeta.passkeys.map((pk) => (
                    <div
                      key={pk.id}
                      className="flex items-center justify-between p-2.5 bg-slate-900 border border-slate-800 rounded-lg"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-200 flex items-center gap-2">
                          <span className="truncate">{pk.label}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded border font-mono ${
                              pk.prfSupported
                                ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                                : 'bg-amber-950 text-amber-300 border-amber-800'
                            }`}
                          >
                            {pk.prfSupported ? 'PRF対応 · 単体解除可' : 'PRF未対応'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          登録: {new Date(pk.createdAt).toLocaleString('ja-JP')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemovePasskey(pk.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded transition-colors"
                        title="パスキーを削除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Change Master Password */}
            <form onSubmit={handleChangePassword} className="bg-slate-950/60 border border-slate-800 rounded-lg p-4 space-y-3">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-slate-400" />
                マスターパスワード変更
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="新しいパスワード (8文字以上)"
                  className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
                />
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="確認再入力"
                  className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={isBusy || !newPassword || !activeVek}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 rounded-lg font-medium transition-colors"
              >
                パスワードを更新
              </button>
            </form>

            {/* Disable Lock */}
            <div className="pt-2 border-t border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={handleDisableLock}
                className="px-3.5 py-2 bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-800/70 rounded-lg font-medium flex items-center gap-1.5 transition-colors"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>保管庫ロックを無効化</span>
              </button>
            </div>
          </div>
        )}

        <FeatureLibraryBadge
          library="なし (ブラウザ標準 WebAuthn API PRF + Web Crypto API PBKDF2 / HKDF / AES-256-GCM)"
          hasNetwork={false}
          networkDetails="通信なし (ブラウザ内ローカル処理)"
        />
      </div>
    </div>
  );
};
