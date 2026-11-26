import React, { useState } from 'react';
import { KeyVaultFile } from '../types/crypto';
import {
  VaultLockMeta,
  unlockVaultWithPassword,
  unlockVaultWithPasskey,
  wipeLockedVaultData,
} from '../utils/vaultLock';
import {
  Lock,
  Fingerprint,
  KeyRound,
  Eye,
  EyeOff,
  AlertTriangle,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';

interface Props {
  meta: VaultLockMeta;
  onUnlocked: (vek: CryptoKey, vault: KeyVaultFile) => void;
  onWiped: () => void;
}

export const VaultLockScreen: React.FC<Props> = ({ meta, onUnlocked, onWiped }) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const hasPrfPasskey = meta.passkeys.some(
    (p) => p.prfSupported && p.prfSaltBase64 && p.ivBase64 && p.wrappedVekBase64
  );

  const handlePasswordUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setError('');
    setIsBusy(true);
    try {
      const { vek, vault } = await unlockVaultWithPassword(password);
      setPassword('');
      onUnlocked(vek, vault);
    } catch (err: any) {
      setError(err.message || 'ロック解除に失敗しました');
    } finally {
      setIsBusy(false);
    }
  };

  const handlePasskeyUnlock = async () => {
    setError('');
    setIsBusy(true);
    try {
      const { vek, vault } = await unlockVaultWithPasskey();
      onUnlocked(vek, vault);
    } catch (err: any) {
      setError(err.message || 'パスキーによるロック解除に失敗しました');
    } finally {
      setIsBusy(false);
    }
  };

  const handleWipe = () => {
    wipeLockedVaultData();
    onWiped();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5 shadow-2xl">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-xl bg-indigo-950/80 border border-indigo-800/60 flex items-center justify-center text-indigo-400">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-base font-semibold text-slate-100">
              Local Crypto Vault はロックされています
            </h1>
            <p className="text-xs text-slate-400">
              鍵と2FAデータは AES-256-GCM で暗号化保護されています
            </p>
          </div>

          {error && (
            <div className="p-3 bg-rose-950/70 border border-rose-800 rounded-lg text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {hasPrfPasskey && (
            <button
              type="button"
              onClick={handlePasskeyUnlock}
              disabled={isBusy}
              className="w-full py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              {isBusy ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Fingerprint className="w-4 h-4" />
              )}
              <span>パスキーでロック解除</span>
            </button>
          )}

          <form onSubmit={handlePasswordUnlock} className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1.5 font-medium">
                マスターパスワード
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="マスターパスワードを入力"
                  autoFocus={!hasPrfPasskey}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 pr-9 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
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

            <button
              type="submit"
              disabled={isBusy || !password}
              className={`w-full py-2.5 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                hasPrfPasskey
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm'
              } disabled:opacity-40`}
            >
              <KeyRound className="w-4 h-4" />
              <span>パスワードでロック解除</span>
            </button>
          </form>

          <div className="pt-3 border-t border-slate-800/80 text-center">
            {!showResetConfirm ? (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                className="text-[11px] text-slate-500 hover:text-rose-400 transition-colors"
              >
                パスワードを忘れた場合（保管庫データを初期化）
              </button>
            ) : (
              <div className="p-3 bg-rose-950/30 border border-rose-900/60 rounded-lg space-y-2.5 text-left">
                <p className="text-[11px] text-rose-200 leading-relaxed">
                  保管庫内のすべての暗号鍵と2FAシークレットを完全に消去し、ロックを解除します。この操作は取り消せません。
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowResetConfirm(false)}
                    className="flex-1 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={handleWipe}
                    className="flex-1 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center justify-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>データを初期化</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <FeatureLibraryBadge
          library="なし (ブラウザ標準 WebAuthn API / Web Crypto API PBKDF2 + HKDF + AES-256-GCM)"
          hasNetwork={false}
          networkDetails="通信なし (ブラウザ内ローカル処理)"
        />
      </div>
    </div>
  );
};
