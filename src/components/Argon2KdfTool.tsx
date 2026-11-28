import React, { useState } from 'react';
import { argon2idAsync, argon2iAsync, argon2dAsync } from '@noble/hashes/argon2.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { KeyVaultFile } from '../types/crypto';
import { appendKeyToVault } from '../utils/vaultStorage';
import { bufferToBase64, bufferToHex, hexToBuffer } from '../utils/cryptoUtils';
import {
  KeyRound,
  RefreshCw,
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  Dices,
  FolderPlus,
  Eye,
  EyeOff,
  Upload,
  Download,
} from 'lucide-react';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';
import { FileLoaderButton } from './FileLoaderButton';

type KdfAlgorithm = 'argon2id' | 'argon2i' | 'argon2d' | 'scrypt' | 'pbkdf2-sha256' | 'pbkdf2-sha512';

interface Props {
  vault?: KeyVaultFile;
  onVaultChange?: (updated: KeyVaultFile) => void;
}

function toPhcBase64(bytes: Uint8Array): string {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return bufferToBase64(buf).replace(/=+$/, '');
}

function fromPhcBase64(b64: string): Uint8Array {
  const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, '=');
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function parseSaltInput(input: string, format: 'hex' | 'utf8'): Uint8Array {
  if (format === 'hex') {
    const clean = input.replace(/\s+/g, '');
    if (clean.length === 0) throw new Error('ソルトを入力してください');
    return new Uint8Array(hexToBuffer(clean));
  }
  const encoded = new TextEncoder().encode(input);
  if (encoded.length === 0) throw new Error('ソルトを入力してください');
  return encoded;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

type KdfInputMode = 'password' | 'file' | 'both';

interface LoadedKeyFile {
  name: string;
  size: number;
  bytes: Uint8Array;
}

function buildKdfInputBytes(
  password: string,
  keyFile: LoadedKeyFile | null,
  mode: KdfInputMode
): Uint8Array {
  if (mode === 'password') {
    if (!password) throw new Error('パスワードまたは入力鍵素材を入力してください');
    return new TextEncoder().encode(password);
  }
  if (mode === 'file') {
    if (!keyFile) throw new Error('キーファイル / 入力ファイルを選択してください');
    return keyFile.bytes;
  }
  if (!password || !keyFile) {
    throw new Error('パスワードとキーファイルの両方を指定してください');
  }
  const pwBytes = new TextEncoder().encode(password);
  const combined = new Uint8Array(pwBytes.length + 1 + keyFile.bytes.length);
  combined.set(pwBytes, 0);
  combined[pwBytes.length] = 0x00;
  combined.set(keyFile.bytes, pwBytes.length + 1);
  return combined;
}

export const Argon2KdfTool: React.FC<Props> = ({ vault, onVaultChange }) => {
  const [activeTab, setActiveTab] = useState<'derive' | 'verify'>('derive');
  const [algo, setAlgo] = useState<KdfAlgorithm>('argon2id');

  const [inputMode, setInputMode] = useState<KdfInputMode>('password');
  const [password, setPassword] = useState('');
  const [keyFile, setKeyFile] = useState<LoadedKeyFile | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [saltFormat, setSaltFormat] = useState<'hex' | 'utf8'>('hex');
  const [saltInput, setSaltInput] = useState(() => {
    const b = window.crypto.getRandomValues(new Uint8Array(16));
    return bufferToHex(b.buffer);
  });

  // Argon2 params
  const [memoryKiB, setMemoryKiB] = useState<number>(16384); // 16 MiB
  const [iterations, setIterations] = useState<number>(3);
  const [parallelism, setParallelism] = useState<number>(1);
  const [pepperKey, setPepperKey] = useState('');
  const [personalization, setPersonalization] = useState('');

  // scrypt params
  const [scryptLogN, setScryptLogN] = useState<number>(14); // N = 16384
  const [scryptR, setScryptR] = useState<number>(8);
  const [scryptP, setScryptP] = useState<number>(1);

  // PBKDF2 params
  const [pbkdf2Iter, setPbkdf2Iter] = useState<number>(310000);

  // Output length
  const [dkLen, setDkLen] = useState<number>(32);

  // Execution state
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    hex: string;
    base64: string;
    phc?: string;
    rawBytes: Uint8Array;
    elapsedMs: number;
    dkLen: number;
  } | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [vaultSavedNotice, setVaultSavedNotice] = useState(false);

  // Verification state
  const [verifyPhcInput, setVerifyPhcInput] = useState('');
  const [verifyInputMode, setVerifyInputMode] = useState<KdfInputMode>('password');
  const [verifyPassword, setVerifyPassword] = useState('');
  const [verifyKeyFile, setVerifyKeyFile] = useState<LoadedKeyFile | null>(null);
  const [showVerifyPw, setShowVerifyPw] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    checked: boolean;
    match?: boolean;
    message?: string;
  }>({ checked: false });

  const handleGenerateRandomSalt = (bytesLen = 16) => {
    const b = window.crypto.getRandomValues(new Uint8Array(bytesLen));
    setSaltFormat('hex');
    setSaltInput(bufferToHex(b.buffer));
  };

  const applyArgonPreset = (m: number, t: number, p: number) => {
    setMemoryKiB(m);
    setIterations(t);
    setParallelism(p);
  };

  const handleDerive = async () => {
    setError('');
    setVaultSavedNotice(false);

    let inputBytes: Uint8Array;
    try {
      inputBytes = buildKdfInputBytes(password, keyFile, inputMode);
    } catch (err: any) {
      setError(err.message);
      return;
    }

    let saltBytes: Uint8Array;
    try {
      saltBytes = parseSaltInput(saltInput, saltFormat);
      if (algo.startsWith('argon2') && saltBytes.length < 8) {
        throw new Error('Argon2 のソルトは 8 バイト以上必要です');
      }
    } catch (err: any) {
      setError(err.message || 'ソルトが不正です');
      return;
    }

    setIsRunning(true);
    setProgress(0);
    const start = performance.now();

    try {
      let derived: Uint8Array;
      let phc: string | undefined;

      if (algo === 'argon2id' || algo === 'argon2i' || algo === 'argon2d') {
        const fn =
          algo === 'argon2id'
            ? argon2idAsync
            : algo === 'argon2i'
            ? argon2iAsync
            : argon2dAsync;

        derived = await fn(inputBytes, saltBytes, {
          m: memoryKiB,
          t: iterations,
          p: parallelism,
          dkLen,
          key: pepperKey ? pepperKey : undefined,
          personalization: personalization ? personalization : undefined,
          asyncTick: 10,
          onProgress: (prog) => setProgress(Math.round(prog * 100)),
        });

        if (!pepperKey && !personalization) {
          phc = `$${algo}$v=19$m=${memoryKiB},t=${iterations},p=${parallelism}$${toPhcBase64(
            saltBytes
          )}$${toPhcBase64(derived)}`;
        }
      } else if (algo === 'scrypt') {
        const N = 2 ** scryptLogN;
        derived = await scryptAsync(inputBytes, saltBytes, {
          N,
          r: scryptR,
          p: scryptP,
          dkLen,
          asyncTick: 10,
          onProgress: (prog) => setProgress(Math.round(prog * 100)),
        });
      } else {
        const hashName = algo === 'pbkdf2-sha512' ? 'SHA-512' : 'SHA-256';
        const inputCopy = new ArrayBuffer(inputBytes.byteLength);
        new Uint8Array(inputCopy).set(inputBytes);
        const baseKey = await window.crypto.subtle.importKey(
          'raw',
          inputCopy,
          'PBKDF2',
          false,
          ['deriveBits']
        );
        const saltCopy = new ArrayBuffer(saltBytes.byteLength);
        new Uint8Array(saltCopy).set(saltBytes);
        const bits = await window.crypto.subtle.deriveBits(
          {
            name: 'PBKDF2',
            salt: saltCopy,
            iterations: pbkdf2Iter,
            hash: hashName,
          },
          baseKey,
          dkLen * 8
        );
        derived = new Uint8Array(bits);
        setProgress(100);
      }

      const outBuf = new ArrayBuffer(derived.byteLength);
      new Uint8Array(outBuf).set(derived);

      setResult({
        hex: bufferToHex(outBuf),
        base64: bufferToBase64(outBuf),
        phc,
        rawBytes: new Uint8Array(outBuf),
        elapsedMs: Math.round(performance.now() - start),
        dkLen,
      });
      setProgress(100);
    } catch (err: any) {
      setError(err?.message || '鍵導出処理に失敗しました');
    } finally {
      setIsRunning(false);
    }
  };

  const handleSaveToVault = () => {
    if (!result || !vault || !onVaultChange) return;
    const { updatedVault } = appendKeyToVault(vault, {
      title: `KDF 派生鍵 (${algo.toUpperCase()})`,
      memo: `KDF: ${algo} / ${result.dkLen * 8}bit`,
      type: result.dkLen === 32 ? 'aes-gcm' : 'passphrase',
      algorithmDetails: {
        name: algo.toUpperCase(),
        length: result.dkLen * 8,
      },
      rawKeyBase64: result.base64,
      rawKeyHex: result.hex,
    });
    onVaultChange(updatedVault);
    setVaultSavedNotice(true);
    setTimeout(() => setVaultSavedNotice(false), 4000);
  };

  const handleVerifyPhc = async () => {
    setError('');
    setVerifyResult({ checked: false });
    if (!verifyPhcInput.trim()) {
      setVerifyResult({ checked: true, match: false, message: 'PHC 文字列を入力してください' });
      return;
    }

    let inputBytes: Uint8Array;
    try {
      inputBytes = buildKdfInputBytes(verifyPassword, verifyKeyFile, verifyInputMode);
    } catch (err: any) {
      setVerifyResult({ checked: true, match: false, message: err.message });
      return;
    }

    try {
      const parts = verifyPhcInput.trim().split('$').filter(Boolean);
      // Expected: [argon2id|argon2i|argon2d, v=19, m=...,t=...,p=..., saltB64, hashB64]
      if (parts.length !== 5) {
        throw new Error('PHC 文字列の形式が正しくありません');
      }
      const [alg, versionPart, paramPart, saltB64, hashB64] = parts;
      if (alg !== 'argon2id' && alg !== 'argon2i' && alg !== 'argon2d') {
        throw new Error(`未対応のアルゴリズムです: ${alg}`);
      }
      const version = parseInt(versionPart.replace('v=', ''), 10) || 19;
      const paramMap: Record<string, number> = {};
      for (const kv of paramPart.split(',')) {
        const [k, v] = kv.split('=');
        paramMap[k] = parseInt(v, 10);
      }
      const m = paramMap.m;
      const t = paramMap.t;
      const p = paramMap.p;
      if (!m || !t || !p) {
        throw new Error('PHC パラメータ m, t, p の読み取りに失敗しました');
      }

      const saltBytes = fromPhcBase64(saltB64);
      const expectedHash = fromPhcBase64(hashB64);

      setIsRunning(true);
      setProgress(0);
      const fn =
        alg === 'argon2id'
          ? argon2idAsync
          : alg === 'argon2i'
          ? argon2iAsync
          : argon2dAsync;

      const computed = await fn(inputBytes, saltBytes, {
        m,
        t,
        p,
        version,
        dkLen: expectedHash.length,
        asyncTick: 10,
        onProgress: (prog) => setProgress(Math.round(prog * 100)),
      });

      const isMatch = constantTimeEqual(computed, expectedHash);
      setVerifyResult({
        checked: true,
        match: isMatch,
        message: isMatch
          ? `検証成功: 入力素材は ${alg} (m=${m}, t=${t}, p=${p}) ハッシュと一致しました。`
          : '検証失敗: 入力素材が一致しません。',
      });
    } catch (err: any) {
      setVerifyResult({
        checked: true,
        match: false,
        message: err?.message || '検証処理に失敗しました',
      });
    } finally {
      setIsRunning(false);
    }
  };

  const handleDownloadBinaryKey = () => {
    if (!result) return;
    const copy = new Uint8Array(result.rawBytes.length);
    copy.set(result.rawBytes);
    const blob = new Blob([copy], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kdf_${algo}_${result.dkLen * 8}bit.key`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopy = (val: string, id: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-6">
      <FeatureLibraryBadge
        library="@noble/hashes (argon2 / scrypt) / ブラウザ標準 Web Crypto API (PBKDF2)"
        hasNetwork={false}
        networkDetails="通信なし (ブラウザ内ローカル処理)"
      />

      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <KeyRound className="w-5 h-5 text-indigo-400" />
          <h2 className="text-base font-bold text-slate-100">Argon2id / KDF 鍵導出</h2>
        </div>

        <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('derive')}
            className={`px-3 py-1 rounded transition-colors ${
              activeTab === 'derive' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            鍵導出・ハッシュ生成
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('verify')}
            className={`px-3 py-1 rounded transition-colors ${
              activeTab === 'verify' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            PHC ハッシュ照合
          </button>
        </div>
      </div>

      {activeTab === 'derive' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5 text-xs">
          {/* Algorithm Selection */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {(
              [
                { id: 'argon2id', label: 'Argon2id', sub: 'RFC 9106 推奨' },
                { id: 'argon2i', label: 'Argon2i', sub: 'サイドチャネル耐性' },
                { id: 'argon2d', label: 'Argon2d', sub: 'GPU 耐性' },
                { id: 'scrypt', label: 'scrypt', sub: 'RFC 7914' },
                { id: 'pbkdf2-sha256', label: 'PBKDF2', sub: 'HMAC-SHA256' },
                { id: 'pbkdf2-sha512', label: 'PBKDF2', sub: 'HMAC-SHA512' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setAlgo(item.id)}
                className={`p-2.5 rounded-lg border text-left transition-colors ${
                  algo === item.id
                    ? 'bg-indigo-950/60 border-indigo-500 text-slate-100'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="font-semibold">{item.label}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{item.sub}</div>
              </button>
            ))}
          </div>

          {error && (
            <div className="p-3 bg-rose-950/70 border border-rose-800 rounded-lg text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Password / Keyfile & Salt */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-slate-300 font-medium">入力鍵素材</label>
                <div className="flex rounded bg-slate-950 p-0.5 border border-slate-800 text-[11px]">
                  {(
                    [
                      { id: 'password', label: 'パスワード' },
                      { id: 'file', label: 'ファイル' },
                      { id: 'both', label: '両方' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setInputMode(m.id)}
                      className={`px-2 py-0.5 rounded transition-colors ${
                        inputMode === m.id ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {(inputMode === 'password' || inputMode === 'both') && (
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="パスワードを入力"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 pr-14 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-200 flex items-center gap-1"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              )}

              {(inputMode === 'file' || inputMode === 'both') && (
                <label className="flex items-center justify-between gap-2 px-3 py-2 border border-dashed border-slate-700 hover:border-indigo-500/60 bg-slate-950 rounded-lg cursor-pointer">
                  <input
                    type="file"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const buf = await f.arrayBuffer();
                      setKeyFile({ name: f.name, size: f.size, bytes: new Uint8Array(buf) });
                    }}
                  />
                  <div className="flex items-center gap-2 min-w-0">
                    <Upload className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    {keyFile ? (
                      <span className="font-mono text-indigo-300 truncate">
                        {keyFile.name} ({keyFile.size.toLocaleString()} B)
                      </span>
                    ) : (
                      <span className="text-slate-400">キーファイル / 任意ファイルを選択</span>
                    )}
                  </div>
                </label>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-slate-300 font-medium">ソルト</label>
                <div className="flex items-center gap-2">
                  <select
                    value={saltFormat}
                    onChange={(e) => setSaltFormat(e.target.value as 'hex' | 'utf8')}
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-0.5 text-[11px] text-slate-300"
                  >
                    <option value="hex">Hex</option>
                    <option value="utf8">UTF-8</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => handleGenerateRandomSalt(16)}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300"
                  >
                    <Dices className="w-3 h-3" />
                    <span>乱数生成</span>
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={saltInput}
                onChange={(e) => setSaltInput(e.target.value)}
                placeholder={saltFormat === 'hex' ? '16バイト以上のHex文字列' : '8文字以上の文字列'}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Algorithm Specific Options */}
          {algo.startsWith('argon2') && (
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">Argon2 コストパラメータ</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyArgonPreset(4096, 2, 1)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
                  >
                    高速 4MiB
                  </button>
                  <button
                    type="button"
                    onClick={() => applyArgonPreset(19456, 2, 1)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 text-[11px]"
                  >
                    OWASP標準 19MiB
                  </button>
                  <button
                    type="button"
                    onClick={() => applyArgonPreset(47104, 1, 1)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[11px]"
                  >
                    OWASP推奨 46MiB
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">メモリ m (KiB)</label>
                  <input
                    type="number"
                    min={8}
                    max={262144}
                    value={memoryKiB}
                    onChange={(e) => setMemoryKiB(Math.max(8, Number(e.target.value) || 8))}
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">反復回数 t</label>
                  <input
                    type="number"
                    min={1}
                    max={32}
                    value={iterations}
                    onChange={(e) => setIterations(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">並列度 p</label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={parallelism}
                    onChange={(e) => setParallelism(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">出力長 (バイト)</label>
                  <select
                    value={dkLen}
                    onChange={(e) => setDkLen(Number(e.target.value))}
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                  >
                    <option value={16}>16 バイト / 128bit</option>
                    <option value={32}>32 バイト / 256bit</option>
                    <option value={64}>64 バイト / 512bit</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-slate-400 mb-1">追加秘密鍵 Key (任意)</label>
                  <input
                    type="text"
                    value={pepperKey}
                    onChange={(e) => setPepperKey(e.target.value)}
                    placeholder="任意"
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">ドメイン識別子 Personalization (任意)</label>
                  <input
                    type="text"
                    value={personalization}
                    onChange={(e) => setPersonalization(e.target.value)}
                    placeholder="任意"
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {algo === 'scrypt' && (
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">コスト係数 N (2^x)</label>
                <select
                  value={scryptLogN}
                  onChange={(e) => setScryptLogN(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                >
                  {[10, 12, 14, 15, 16, 17].map((exp) => (
                    <option key={exp} value={exp}>
                      2^{exp} ({(2 ** exp).toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">ブロックサイズ r</label>
                <input
                  type="number"
                  min={1}
                  max={32}
                  value={scryptR}
                  onChange={(e) => setScryptR(Math.max(1, Number(e.target.value) || 8))}
                  className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">並列度 p</label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={scryptP}
                  onChange={(e) => setScryptP(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">出力長 (バイト)</label>
                <select
                  value={dkLen}
                  onChange={(e) => setDkLen(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                >
                  <option value={16}>16 バイト</option>
                  <option value={32}>32 バイト</option>
                  <option value={64}>64 バイト</option>
                </select>
              </div>
            </div>
          )}

          {(algo === 'pbkdf2-sha256' || algo === 'pbkdf2-sha512') && (
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">反復回数</label>
                <input
                  type="number"
                  min={1000}
                  max={2000000}
                  value={pbkdf2Iter}
                  onChange={(e) => setPbkdf2Iter(Math.max(1000, Number(e.target.value) || 100000))}
                  className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">出力長 (バイト)</label>
                <select
                  value={dkLen}
                  onChange={(e) => setDkLen(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                >
                  <option value={16}>16 バイト</option>
                  <option value={32}>32 バイト</option>
                  <option value={64}>64 バイト</option>
                </select>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleDerive}
            disabled={isRunning}
            className="w-full py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            <RefreshCw className={`w-4 h-4 ${isRunning ? 'animate-spin' : ''}`} />
            <span>{isRunning ? `計算中... ${progress}%` : '鍵を導出する'}</span>
          </button>

          {result && (
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <span className="font-semibold text-emerald-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  導出完了 ({result.elapsedMs} ms · {result.dkLen * 8} bit)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadBinaryKey}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>鍵ファイル保存</span>
                  </button>
                  {vault && onVaultChange && (
                    <button
                      type="button"
                      onClick={handleSaveToVault}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 transition-colors"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>{vaultSavedNotice ? '保管庫へ保存済み' : '鍵保管庫に保存'}</span>
                    </button>
                  )}
                </div>
              </div>

              {result.phc && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>PHC フォーマット文字列</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(result.phc!, 'phc')}
                      className="flex items-center gap-1 text-slate-300 hover:text-white"
                    >
                      {copiedKey === 'phc' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>コピー</span>
                    </button>
                  </div>
                  <code className="block p-2.5 bg-slate-900 border border-slate-800 rounded font-mono text-indigo-300 break-all select-all">
                    {result.phc}
                  </code>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-400">
                  <span>Hex</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(result.hex, 'hex')}
                    className="flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    {copiedKey === 'hex' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>コピー</span>
                  </button>
                </div>
                <code className="block p-2.5 bg-slate-900 border border-slate-800 rounded font-mono text-emerald-300 break-all select-all">
                  {result.hex}
                </code>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-400">
                  <span>Base64</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(result.base64, 'b64')}
                    className="flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    {copiedKey === 'b64' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>コピー</span>
                  </button>
                </div>
                <code className="block p-2.5 bg-slate-900 border border-slate-800 rounded font-mono text-slate-200 break-all select-all">
                  {result.base64}
                </code>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="max-w-2xl mx-auto bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <h3 className="text-sm font-semibold text-slate-100">PHC ハッシュ文字列のパスワード照合</h3>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-slate-400">PHC 文字列 ($argon2id$v=19$...)</label>
              <FileLoaderButton
                mode="text"
                label="ファイルから読込"
                onFileLoaded={(content) => setVerifyPhcInput(content.trim())}
              />
            </div>
            <textarea
              rows={3}
              value={verifyPhcInput}
              onChange={(e) => setVerifyPhcInput(e.target.value)}
              placeholder="$argon2id$v=19$m=16384,t=3,p=1$..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-slate-400">照合する鍵素材</label>
              <div className="flex items-center gap-2">
                <div className="flex rounded bg-slate-950 p-0.5 border border-slate-800 text-[11px]">
                  {(
                    [
                      { id: 'password', label: 'パスワード' },
                      { id: 'file', label: 'ファイル' },
                      { id: 'both', label: '両方' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setVerifyInputMode(m.id)}
                      className={`px-2 py-0.5 rounded transition-colors ${
                        verifyInputMode === m.id ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {(verifyInputMode === 'password' || verifyInputMode === 'both') && (
                  <button
                    type="button"
                    onClick={() => setShowVerifyPw(!showVerifyPw)}
                    className="text-slate-400 hover:text-slate-200 flex items-center gap-1"
                  >
                    {showVerifyPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showVerifyPw ? '隠す' : '表示'}</span>
                  </button>
                )}
              </div>
            </div>

            {(verifyInputMode === 'password' || verifyInputMode === 'both') && (
              <input
                type={showVerifyPw ? 'text' : 'password'}
                value={verifyPassword}
                onChange={(e) => setVerifyPassword(e.target.value)}
                placeholder="パスワードを入力"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            )}

            {(verifyInputMode === 'file' || verifyInputMode === 'both') && (
              <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-700 hover:border-indigo-500/60 bg-slate-950 rounded-lg cursor-pointer">
                <input
                  type="file"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const buf = await f.arrayBuffer();
                    setVerifyKeyFile({ name: f.name, size: f.size, bytes: new Uint8Array(buf) });
                  }}
                />
                <Upload className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {verifyKeyFile ? (
                  <span className="font-mono text-indigo-300 truncate">
                    {verifyKeyFile.name} ({verifyKeyFile.size.toLocaleString()} B)
                  </span>
                ) : (
                  <span className="text-slate-400">照合するキーファイルを選択</span>
                )}
              </label>
            )}
          </div>

          <button
            type="button"
            onClick={handleVerifyPhc}
            disabled={isRunning}
            className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${isRunning ? 'animate-spin' : ''}`} />
            <span>{isRunning ? `検証中... ${progress}%` : 'ハッシュを照合する'}</span>
          </button>

          {verifyResult.checked && (
            <div
              className={`p-4 rounded-lg border flex items-start gap-2.5 ${
                verifyResult.match
                  ? 'bg-emerald-950/50 border-emerald-800 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-800 text-rose-200'
              }`}
            >
              {verifyResult.match ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{verifyResult.message}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
