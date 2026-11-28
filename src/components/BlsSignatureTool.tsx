import React, { useState } from 'react';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import type { BlsSigs } from '@noble/curves/abstract/bls.js';
import { KeyVaultFile } from '../types/crypto';
import { appendKeyToVault } from '../utils/vaultStorage';
import {
  FileSignature,
  Users,
  Plus,
  Trash2,
  Dices,
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  FolderPlus,
  Upload,
  Download,
  FileText,
  File as FileIcon,
} from 'lucide-react';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';
import { FileLoaderButton } from './FileLoaderButton';

interface Props {
  vault?: KeyVaultFile;
  onVaultChange?: (updated: KeyVaultFile) => void;
}

type BlsVariant = 'short' | 'long';

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('有効な16進数文字列を入力してください');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    out[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return out;
}

interface SignerEntry {
  id: string;
  name: string;
  secretKeyHex: string;
  publicKeyHex: string;
  message: string;
  fileName?: string;
  fileBytes?: Uint8Array;
  signatureHex: string;
}

interface LoadedFileState {
  name: string;
  size: number;
  bytes: Uint8Array;
}

interface BlsDriver {
  keygen(): { secretKeyHex: string; publicKeyHex: string };
  getPublicKeyHex(secretKey: Uint8Array): string;
  signHex(msgBytes: Uint8Array, secretKey: Uint8Array, dst?: string): string;
  verifySingle(sigBytes: Uint8Array, msgBytes: Uint8Array, pubBytes: Uint8Array, dst?: string): boolean;
  aggregateSameMessage(
    sigBytesList: Uint8Array[],
    pubBytesList: Uint8Array[],
    msgBytes: Uint8Array
  ): { aggSigHex: string; aggPubHex: string; valid: boolean };
  aggregateBatch(
    sigBytesList: Uint8Array[],
    items: { msgBytes: Uint8Array; publicKey: Uint8Array }[]
  ): { aggSigHex: string; valid: boolean };
}

function makeBlsDriver<P, S>(scheme: BlsSigs<P, S>): BlsDriver {
  const hashMsg = (msgBytes: Uint8Array, dst?: string) =>
    dst && dst.trim() ? scheme.hash(msgBytes, dst.trim()) : scheme.hash(msgBytes);

  return {
    keygen: () => {
      const { secretKey, publicKey } = scheme.keygen();
      return { secretKeyHex: toHex(secretKey), publicKeyHex: publicKey.toHex() };
    },
    getPublicKeyHex: (secretKey) => scheme.getPublicKey(secretKey).toHex(),
    signHex: (msgBytes, secretKey, dst) => scheme.sign(hashMsg(msgBytes, dst), secretKey).toHex(),
    verifySingle: (sigBytes, msgBytes, pubBytes, dst) =>
      scheme.verify(sigBytes, hashMsg(msgBytes, dst), pubBytes),
    aggregateSameMessage: (sigBytesList, pubBytesList, msgBytes) => {
      const aggSig = scheme.aggregateSignatures(sigBytesList);
      const aggPub = scheme.aggregatePublicKeys(pubBytesList);
      const valid = scheme.verify(aggSig, scheme.hash(msgBytes), aggPub);
      return {
        aggSigHex: aggSig.toHex(),
        aggPubHex: aggPub.toHex(),
        valid,
      };
    },
    aggregateBatch: (sigBytesList, items) => {
      const aggSig = scheme.aggregateSignatures(sigBytesList);
      const valid = scheme.verifyBatch(
        aggSig,
        items.map((item) => ({
          message: scheme.hash(item.msgBytes),
          publicKey: item.publicKey,
        }))
      );
      return {
        aggSigHex: aggSig.toHex(),
        valid,
      };
    },
  };
}

const SHORT_DRIVER = makeBlsDriver(bls12_381.shortSignatures);
const LONG_DRIVER = makeBlsDriver(bls12_381.longSignatures);

export const BlsSignatureTool: React.FC<Props> = ({ vault, onVaultChange }) => {
  const [variant, setVariant] = useState<BlsVariant>('short');
  const [activeTab, setActiveTab] = useState<'single' | 'aggregate'>('single');

  // Single sign / verify
  const [singleTargetType, setSingleTargetType] = useState<'text' | 'file'>('text');
  const [singleFile, setSingleFile] = useState<LoadedFileState | null>(null);
  const [secretKeyHex, setSecretKeyHex] = useState('');
  const [publicKeyHex, setPublicKeyHex] = useState('');
  const [message, setMessage] = useState('BLS12-381 threshold & aggregate signature test');
  const [dstTag, setDstTag] = useState('');
  const [signatureHex, setSignatureHex] = useState('');
  const [verifyResult, setVerifyResult] = useState<{ tested: boolean; valid?: boolean; msg?: string }>({
    tested: false,
  });
  const [savedNotice, setSavedNotice] = useState(false);

  // Aggregation workspace
  const [aggSameMessageMode, setAggSameMessageMode] = useState(true);
  const [aggTargetType, setAggTargetType] = useState<'text' | 'file'>('text');
  const [aggSharedFile, setAggSharedFile] = useState<LoadedFileState | null>(null);
  const [sharedMessage, setSharedMessage] = useState('Consensus block #1048576');
  const [signers, setSigners] = useState<SignerEntry[]>([]);
  const [aggregatedSigHex, setAggregatedSigHex] = useState('');
  const [aggregatedPubHex, setAggregatedPubHex] = useState('');
  const [aggVerifyResult, setAggVerifyResult] = useState<{ tested: boolean; valid?: boolean; msg?: string }>({
    tested: false,
  });

  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const getDriver = (v: BlsVariant = variant): BlsDriver =>
    v === 'short' ? SHORT_DRIVER : LONG_DRIVER;

  const handleVariantChange = (next: BlsVariant) => {
    setVariant(next);
    setSecretKeyHex('');
    setPublicKeyHex('');
    setSignatureHex('');
    setVerifyResult({ tested: false });
    setSigners([]);
    setAggregatedSigHex('');
    setAggregatedPubHex('');
    setAggVerifyResult({ tested: false });
    setError('');
  };

  const handleGenerateKeyPair = () => {
    setError('');
    setSavedNotice(false);
    const { secretKeyHex: skHex, publicKeyHex: pkHex } = getDriver().keygen();
    setSecretKeyHex(skHex);
    setPublicKeyHex(pkHex);
    setSignatureHex('');
    setVerifyResult({ tested: false });
  };

  const handleDerivePublicFromSecret = (skHex: string) => {
    setSecretKeyHex(skHex);
    try {
      const sk = fromHex(skHex);
      setPublicKeyHex(getDriver().getPublicKeyHex(sk));
      setError('');
    } catch {
      // ignore incomplete hex while typing
    }
  };

  const getSinglePayloadBytes = (): Uint8Array => {
    if (singleTargetType === 'file') {
      if (!singleFile) throw new Error('署名・検証対象のファイルを選択してください');
      return singleFile.bytes;
    }
    return new TextEncoder().encode(message);
  };

  const handleSign = () => {
    setError('');
    setVerifyResult({ tested: false });
    try {
      const driver = getDriver();
      const sk = fromHex(secretKeyHex);
      const msgBytes = getSinglePayloadBytes();
      setSignatureHex(driver.signHex(msgBytes, sk, dstTag));
      setPublicKeyHex(driver.getPublicKeyHex(sk));
    } catch (err: any) {
      setError(err?.message || 'BLS 署名生成に失敗しました');
    }
  };

  const handleVerifySingle = () => {
    setError('');
    try {
      const driver = getDriver();
      const sigBytes = fromHex(signatureHex);
      const pubBytes = fromHex(publicKeyHex);
      const msgBytes = getSinglePayloadBytes();
      const valid = driver.verifySingle(sigBytes, msgBytes, pubBytes, dstTag);
      setVerifyResult({
        tested: true,
        valid,
        msg: valid ? '検証成功: ペアリング等式が成立しました' : '検証失敗: 署名・公開鍵・データが一致しません',
      });
    } catch (err: any) {
      setVerifyResult({
        tested: true,
        valid: false,
        msg: err?.message || '署名検証中にエラーが発生しました',
      });
    }
  };

  const handleSaveToVault = () => {
    if (!vault || !onVaultChange || !publicKeyHex) return;
    const { updatedVault } = appendKeyToVault(vault, {
      title: `BLS12-381 (${variant === 'short' ? 'Short Sig' : 'Long Sig'})`,
      memo: `BLS12-381 ${variant} 署名鍵ペア`,
      type: 'bls',
      algorithmDetails: {
        name: 'BLS12-381',
        mode: variant,
      },
      rawKeyHex: secretKeyHex || undefined,
      extraData: {
        publicKeyHex,
        variant,
      },
    });
    onVaultChange(updatedVault);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3500);
  };

  // Aggregation handlers
  const getSharedPayloadBytes = (nextSharedMsg?: string): Uint8Array => {
    if (aggTargetType === 'file') {
      if (!aggSharedFile) throw new Error('共通署名対象のファイルを選択してください');
      return aggSharedFile.bytes;
    }
    return new TextEncoder().encode(nextSharedMsg ?? sharedMessage);
  };

  const handleAddSampleSigners = (count = 3) => {
    setError('');
    setAggVerifyResult({ tested: false });
    if (aggSameMessageMode && aggTargetType === 'file' && !aggSharedFile) {
      setError('先に共通署名対象のファイルを選択してください');
      return;
    }
    const driver = getDriver();
    const added: SignerEntry[] = [];
    for (let i = 0; i < count; i++) {
      const { secretKeyHex: skHex, publicKeyHex: pkHex } = driver.keygen();
      const msgText = aggSameMessageMode ? sharedMessage : `Item #${signers.length + i + 1}: verified`;
      const payloadBytes = aggSameMessageMode
        ? getSharedPayloadBytes()
        : new TextEncoder().encode(msgText);
      const sigHex = driver.signHex(payloadBytes, fromHex(skHex));
      added.push({
        id: `bls-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        name: `署名者 ${signers.length + i + 1}`,
        secretKeyHex: skHex,
        publicKeyHex: pkHex,
        message: msgText,
        signatureHex: sigHex,
      });
    }
    setSigners((prev) => [...prev, ...added]);
    setAggregatedSigHex('');
    setAggregatedPubHex('');
  };

  const handleSignAllSigners = (nextSharedMsg?: string, nextSharedFile?: LoadedFileState | null) => {
    setError('');
    try {
      const driver = getDriver();
      const msgToSign = nextSharedMsg ?? sharedMessage;
      const sharedBytes =
        aggTargetType === 'file'
          ? (nextSharedFile ?? aggSharedFile)?.bytes
          : new TextEncoder().encode(msgToSign);
      if (aggSameMessageMode && !sharedBytes) {
        throw new Error('共通署名対象のファイルを選択してください');
      }
      setSigners((prev) =>
        prev.map((s) => {
          const targetBytes = aggSameMessageMode
            ? sharedBytes!
            : s.fileBytes ?? new TextEncoder().encode(s.message);
          const sigHex = driver.signHex(targetBytes, fromHex(s.secretKeyHex));
          return {
            ...s,
            message: aggSameMessageMode ? msgToSign : s.message,
            signatureHex: sigHex,
          };
        })
      );
      setAggregatedSigHex('');
      setAggregatedPubHex('');
      setAggVerifyResult({ tested: false });
    } catch (err: any) {
      setError(err?.message || '再署名エラー');
    }
  };

  const handleAggregateAndVerify = () => {
    setError('');
    if (signers.length < 2) {
      setError('署名集約には2名以上の署名者が必要です');
      return;
    }

    try {
      const driver = getDriver();
      const sigBytesList = signers.map((s) => fromHex(s.signatureHex));
      const pubBytesList = signers.map((s) => fromHex(s.publicKeyHex));

      if (aggSameMessageMode) {
        const { aggSigHex, aggPubHex, valid } = driver.aggregateSameMessage(
          sigBytesList,
          pubBytesList,
          getSharedPayloadBytes()
        );
        setAggregatedSigHex(aggSigHex);
        setAggregatedPubHex(aggPubHex);
        setAggVerifyResult({
          tested: true,
          valid,
          msg: valid
            ? `集約検証成功 (${signers.length}名の署名を 1 つの署名 ${aggSigHex.length / 2} バイトに圧縮・検証)`
            : '集約検証失敗: 集約公開鍵と署名が一致しません',
        });
      } else {
        setAggregatedPubHex('');
        const { aggSigHex, valid } = driver.aggregateBatch(
          sigBytesList,
          signers.map((s) => ({
            msgBytes: s.fileBytes ?? new TextEncoder().encode(s.message),
            publicKey: fromHex(s.publicKeyHex),
          }))
        );
        setAggregatedSigHex(aggSigHex);
        setAggVerifyResult({
          tested: true,
          valid,
          msg: valid
            ? `個別データ一括集約検証成功 (${signers.length}件の異なるデータを単一署名 ${aggSigHex.length / 2} バイトで検証)`
            : '一括集約検証失敗: いずれかの署名またはデータが不正です',
        });
      }
    } catch (err: any) {
      setError(err?.message || '署名集約処理に失敗しました');
    }
  };

  const handleDownloadText = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopy = (val: string, id: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const expectedSigBytes = variant === 'short' ? 48 : 96;
  const expectedPubBytes = variant === 'short' ? 96 : 48;

  return (
    <div className="space-y-6">
      <FeatureLibraryBadge
        library="@noble/curves (bls12-381)"
        hasNetwork={false}
        networkDetails="通信なし (ブラウザ内ローカル処理)"
      />

      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <FileSignature className="w-5 h-5 text-indigo-400" />
          <h2 className="text-base font-bold text-slate-100">BLS 署名 (BLS12-381)</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
            <button
              type="button"
              onClick={() => handleVariantChange('short')}
              className={`px-2.5 py-1 rounded transition-colors ${
                variant === 'short' ? 'bg-slate-800 text-indigo-300 font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Short Sig (署名48B / 公開鍵96B)
            </button>
            <button
              type="button"
              onClick={() => handleVariantChange('long')}
              className={`px-2.5 py-1 rounded transition-colors ${
                variant === 'long' ? 'bg-slate-800 text-indigo-300 font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Long Sig (署名96B / 公開鍵48B)
            </button>
          </div>

          <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('single')}
              className={`px-3 py-1 rounded transition-colors ${
                activeTab === 'single' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              単体署名・検証
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('aggregate')}
              className={`px-3 py-1 rounded transition-colors flex items-center gap-1 ${
                activeTab === 'aggregate' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>複数署名集約</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-950/70 border border-rose-800 rounded-lg text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {activeTab === 'single' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-200">
              BLS12-381 鍵ペア・単体署名 ({expectedPubBytes}B 公開鍵 / {expectedSigBytes}B 署名)
            </span>
            <div className="flex items-center gap-2">
              {vault && onVaultChange && publicKeyHex && (
                <button
                  type="button"
                  onClick={handleSaveToVault}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{savedNotice ? '保管庫へ保存済み' : '保管庫へ保存'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleGenerateKeyPair}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
              >
                <Dices className="w-3.5 h-3.5" />
                <span>新しく鍵を生成</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-slate-400">秘密鍵 Hex (32 bytes)</label>
              <input
                type="text"
                value={secretKeyHex}
                onChange={(e) => handleDerivePublicFromSecret(e.target.value)}
                placeholder="64文字のHex秘密鍵"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 font-mono text-amber-300 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-slate-400">公開鍵 Hex ({expectedPubBytes} bytes)</label>
                {publicKeyHex && (
                  <button
                    type="button"
                    onClick={() => handleCopy(publicKeyHex, 'pub')}
                    className="flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    {copiedId === 'pub' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>コピー</span>
                  </button>
                )}
              </div>
              <input
                type="text"
                value={publicKeyHex}
                onChange={(e) => setPublicKeyHex(e.target.value)}
                placeholder="公開鍵 Hex"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 font-mono text-indigo-300 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-slate-400">署名 / 検証対象データ</label>
                <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSingleTargetType('text')}
                    className={`px-2.5 py-1 rounded flex items-center gap-1 transition-colors ${
                      singleTargetType === 'text' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <FileText className="w-3 h-3" />
                    <span>テキスト</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSingleTargetType('file')}
                    className={`px-2.5 py-1 rounded flex items-center gap-1 transition-colors ${
                      singleTargetType === 'file' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <FileIcon className="w-3 h-3" />
                    <span>ファイル</span>
                  </button>
                </div>
              </div>

              {singleTargetType === 'text' ? (
                <textarea
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              ) : (
                <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-slate-800 hover:border-indigo-500/60 bg-slate-950 rounded-lg cursor-pointer transition-colors">
                  <input
                    type="file"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const buf = await f.arrayBuffer();
                      setSingleFile({ name: f.name, size: f.size, bytes: new Uint8Array(buf) });
                      setVerifyResult({ tested: false });
                      setError('');
                    }}
                  />
                  <Upload className="w-5 h-5 text-slate-400 mb-1.5" />
                  {singleFile ? (
                    <div className="text-center">
                      <div className="font-semibold text-indigo-300">{singleFile.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{singleFile.size.toLocaleString()} bytes</div>
                    </div>
                  ) : (
                    <span className="text-slate-400">任意のファイルを選択して署名 / 検証</span>
                  )}
                </label>
              )}
            </div>
            <div className="space-y-1">
              <label className="block text-slate-400">DST ドメイン分離タグ (任意)</label>
              <input
                type="text"
                value={dstTag}
                onChange={(e) => setDstTag(e.target.value)}
                placeholder="省略時は標準DSTを使用"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSign}
              disabled={!secretKeyHex.trim() || (singleTargetType === 'file' && !singleFile)}
              className="flex-1 sm:flex-initial px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold"
            >
              BLS 署名を生成
            </button>
            <button
              type="button"
              onClick={handleVerifySingle}
              disabled={!signatureHex.trim() || !publicKeyHex.trim() || (singleTargetType === 'file' && !singleFile)}
              className="flex-1 sm:flex-initial px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold"
            >
              署名を検証
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-slate-400">署名 Hex ({expectedSigBytes} bytes)</label>
              <div className="flex items-center gap-2">
                <FileLoaderButton
                  mode="text"
                  label="署名読込"
                  onFileLoaded={(content) => setSignatureHex(content.trim())}
                />
                {signatureHex && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadText(
                          signatureHex,
                          `${singleTargetType === 'file' && singleFile ? singleFile.name : 'message'}.bls.sig`
                        )
                      }
                      className="flex items-center gap-1 text-slate-300 hover:text-white"
                    >
                      <Download className="w-3 h-3" />
                      <span>保存</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(signatureHex, 'sig')}
                      className="flex items-center gap-1 text-slate-300 hover:text-white"
                    >
                      {copiedId === 'sig' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>コピー</span>
                    </button>
                  </>
                )}
              </div>
            </div>
            <textarea
              rows={2}
              value={signatureHex}
              onChange={(e) => setSignatureHex(e.target.value)}
              placeholder="署名 Hex"
              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-emerald-300 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {verifyResult.tested && (
            <div
              className={`p-3.5 rounded-lg border flex items-center gap-2 ${
                verifyResult.valid
                  ? 'bg-emerald-950/50 border-emerald-800 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-800 text-rose-200'
              }`}
            >
              {verifyResult.valid ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span>{verifyResult.msg}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4 text-xs">
          {/* Aggregate Settings */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setAggSameMessageMode(true);
                    setAggVerifyResult({ tested: false });
                  }}
                  className={`px-3 py-1 rounded transition-colors ${
                    aggSameMessageMode ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  同一メッセージ署名集約
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAggSameMessageMode(false);
                    setAggVerifyResult({ tested: false });
                  }}
                  className={`px-3 py-1 rounded transition-colors ${
                    !aggSameMessageMode ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  個別メッセージ一括検証
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddSampleSigners(3)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>署名者3名を追加</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSampleSigners(1)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>1名追加</span>
                </button>
              </div>
            </div>

            {aggSameMessageMode && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-400">全署名者共通の署名対象</label>
                  <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
                    <button
                      type="button"
                      onClick={() => setAggTargetType('text')}
                      className={`px-2.5 py-1 rounded flex items-center gap-1 transition-colors ${
                        aggTargetType === 'text' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FileText className="w-3 h-3" />
                      <span>テキスト</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAggTargetType('file')}
                      className={`px-2.5 py-1 rounded flex items-center gap-1 transition-colors ${
                        aggTargetType === 'file' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FileIcon className="w-3 h-3" />
                      <span>ファイル</span>
                    </button>
                  </div>
                </div>

                {aggTargetType === 'text' ? (
                  <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                    <input
                      type="text"
                      value={sharedMessage}
                      onChange={(e) => setSharedMessage(e.target.value)}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                    {signers.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSignAllSigners()}
                        className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 font-medium shrink-0"
                      >
                        この内容で全員再署名
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                    <label className="flex-1 flex items-center gap-2 px-3 py-2 border border-dashed border-slate-700 hover:border-indigo-500/60 bg-slate-950 rounded-lg cursor-pointer">
                      <input
                        type="file"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const buf = await f.arrayBuffer();
                          const nextFile = { name: f.name, size: f.size, bytes: new Uint8Array(buf) };
                          setAggSharedFile(nextFile);
                          if (signers.length > 0) {
                            handleSignAllSigners(undefined, nextFile);
                          }
                        }}
                      />
                      <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                      {aggSharedFile ? (
                        <span className="font-mono text-indigo-300 truncate">
                          {aggSharedFile.name} ({aggSharedFile.size.toLocaleString()} bytes)
                        </span>
                      ) : (
                        <span className="text-slate-400">共通ファイルを選択</span>
                      )}
                    </label>
                    {signers.length > 0 && aggSharedFile && (
                      <button
                        type="button"
                        onClick={() => handleSignAllSigners()}
                        className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 font-medium shrink-0"
                      >
                        このファイルで全員再署名
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {signers.length === 0 ? (
              <div className="p-8 border border-dashed border-slate-800 rounded-lg text-center text-slate-500">
                「署名者3名を追加」を押すと鍵ペアと署名が自動生成され、1つの集約署名へ圧縮できます。
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {signers.map((s, idx) => (
                  <div
                    key={s.id}
                    className="p-3 bg-slate-950 border border-slate-800 rounded-lg space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">{s.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSigners((prev) => prev.filter((item) => item.id !== s.id));
                          setAggregatedSigHex('');
                          setAggVerifyResult({ tested: false });
                        }}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {!aggSameMessageMode && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        {s.fileBytes ? (
                          <div className="flex-1 flex items-center justify-between bg-slate-900 border border-indigo-800/60 rounded px-2.5 py-1.5 font-mono text-indigo-300">
                            <span className="truncate">
                              [ファイル] {s.fileName} ({s.fileBytes.length.toLocaleString()} B)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const sigHex = getDriver().signHex(
                                  new TextEncoder().encode(s.message),
                                  fromHex(s.secretKeyHex)
                                );
                                setSigners((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, fileBytes: undefined, fileName: undefined, signatureHex: sigHex } : item
                                  )
                                );
                                setAggregatedSigHex('');
                                setAggVerifyResult({ tested: false });
                              }}
                              className="text-[11px] text-slate-400 hover:text-white ml-2 shrink-0"
                            >
                              テキストへ戻す
                            </button>
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={s.message}
                            onChange={(e) => {
                              const val = e.target.value;
                              const sigHex = getDriver().signHex(
                                new TextEncoder().encode(val),
                                fromHex(s.secretKeyHex)
                              );
                              setSigners((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, message: val, signatureHex: sigHex } : item
                                )
                              );
                              setAggregatedSigHex('');
                              setAggVerifyResult({ tested: false });
                            }}
                            className="flex-1 bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 font-mono text-slate-200"
                          />
                        )}
                        <label className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded cursor-pointer flex items-center gap-1 text-slate-300 shrink-0">
                          <input
                            type="file"
                            className="hidden"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              const buf = await f.arrayBuffer();
                              const fileBytes = new Uint8Array(buf);
                              const sigHex = getDriver().signHex(fileBytes, fromHex(s.secretKeyHex));
                              setSigners((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, fileName: f.name, fileBytes, signatureHex: sigHex } : item
                                )
                              );
                              setAggregatedSigHex('');
                              setAggVerifyResult({ tested: false });
                            }}
                          />
                          <Upload className="w-3 h-3" />
                          <span>ファイル署名</span>
                        </label>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono text-slate-400">
                      <div className="truncate">PK: {s.publicKeyHex}</div>
                      <div className="truncate text-emerald-400/90">Sig: {s.signatureHex}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleAggregateAndVerify}
              disabled={signers.length < 2}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold"
            >
              {signers.length} 件の署名を 1 つに集約して検証
            </button>

            {aggregatedSigHex && (
              <div className="bg-slate-950 border border-slate-800 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-indigo-300">
                    サイズ比較: 個別合計 {signers.length * expectedSigBytes} bytes → 集約後 {aggregatedSigHex.length / 2} bytes
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(aggregatedSigHex, 'aggSig')}
                    className="flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    {copiedId === 'aggSig' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>集約署名をコピー</span>
                  </button>
                </div>
                <code className="block p-2.5 bg-slate-900 border border-slate-800 rounded font-mono text-emerald-300 break-all select-all">
                  {aggregatedSigHex}
                </code>
                {aggregatedPubHex && (
                  <div className="space-y-1">
                    <div className="text-slate-400">集約公開鍵 Hex</div>
                    <code className="block p-2.5 bg-slate-900 border border-slate-800 rounded font-mono text-indigo-300 break-all select-all">
                      {aggregatedPubHex}
                    </code>
                  </div>
                )}
              </div>
            )}

            {aggVerifyResult.tested && (
              <div
                className={`p-3.5 rounded-lg border flex items-center gap-2 ${
                  aggVerifyResult.valid
                    ? 'bg-emerald-950/50 border-emerald-800 text-emerald-200'
                    : 'bg-rose-950/50 border-rose-800 text-rose-200'
                }`}
              >
                {aggVerifyResult.valid ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{aggVerifyResult.msg}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
