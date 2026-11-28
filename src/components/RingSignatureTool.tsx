import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  generateDummyRingMembers,
  createRingSignature,
  verifyRingSignature,
  RingKeyPair,
  RingMember,
  RingSignaturePackage,
  RingVerificationResult,
} from '../utils/ringSignatureUtils';
import { KeyVaultFile } from '../types/crypto';
import { FileLoaderButton } from './FileLoaderButton';
import {
  ShieldAlert,
  ShieldCheck,
  Users,
  UserCheck,
  Plus,
  Trash2,
  Copy,
  Check,
  KeyRound,
  FileSignature,
  Download,
  AlertTriangle,
  Eye,
  EyeOff,
  FileText,
  FileLock,
  Upload,
} from 'lucide-react';

interface Props {
  vault?: KeyVaultFile;
  onNavigateToKeyGenerator?: () => void;
}

export const RingSignatureTool: React.FC<Props> = ({
  vault,
  onNavigateToKeyGenerator,
}) => {
  const [activeTab, setActiveTab] = useState<'sign' | 'verify'>('sign');

  // Signer State
  const ringVaultKeys = vault?.keys.filter((k) => k.type === 'ring' || k.type === 'ed25519') || [];
  const defaultKey: RingKeyPair = ringVaultKeys.length > 0 && ringVaultKeys[0].publicKeyPem && ringVaultKeys[0].privateKeyPem
    ? {
        publicKeyHex: ringVaultKeys[0].publicKeyPem,
        secretKeyHex: ringVaultKeys[0].privateKeyPem,
        label: ringVaultKeys[0].title,
        createdAt: Date.now(),
      }
    : {
        publicKeyHex: '',
        secretKeyHex: '',
        label: 'あなたの鍵',
        createdAt: Date.now(),
      };

  const [myKeyPair, setMyKeyPair] = useState<RingKeyPair>(defaultKey);
  const [selectedVaultKeyId, setSelectedVaultKeyId] = useState('');
  const [showSecretKey, setShowSecretKey] = useState(false);
  const [signTargetType, setSignTargetType] = useState<'text' | 'file'>('text');
  const [signMessage, setSignMessage] = useState('');
  const [signFile, setSignFile] = useState<{
    name: string;
    size: number;
    bytes: Uint8Array;
    sha256Hex: string;
  } | null>(null);
  const signFileInputRef = useRef<HTMLInputElement>(null);

  const [ringMembers, setRingMembers] = useState<RingMember[]>([]);
  const [newMemberPub, setNewMemberPub] = useState('');
  const [newMemberLabel, setNewMemberLabel] = useState('');
  const [memberError, setMemberError] = useState('');

  const [generatedSignature, setGeneratedSignature] = useState<RingSignaturePackage | null>(null);
  const [signError, setSignError] = useState('');
  const [isSigning, setIsSigning] = useState(false);

  // Verifier State
  const [verifyInputJson, setVerifyInputJson] = useState('');
  const [verifyFile, setVerifyFile] = useState<{
    name: string;
    size: number;
    bytes: Uint8Array;
  } | null>(null);
  const verifyFileInputRef = useRef<HTMLInputElement>(null);
  const [verificationResult, setVerificationResult] = useState<RingVerificationResult | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const parsedVerifyPkg = useMemo(() => {
    try {
      if (!verifyInputJson.trim()) return null;
      return JSON.parse(verifyInputJson.trim()) as RingSignaturePackage;
    } catch {
      return null;
    }
  }, [verifyInputJson]);

  // Initialize ring with user's own key if available
  useEffect(() => {
    if (myKeyPair.publicKeyHex) {
      initDefaultRing(myKeyPair);
    }
  }, [myKeyPair.publicKeyHex]);

  const initDefaultRing = (key: RingKeyPair) => {
    const selfMember: RingMember = {
      publicKeyHex: key.publicKeyHex,
      label: key.label || 'あなた',
      isSelf: true,
    };
    setRingMembers([selfMember]);
  };

  const shuffleArray = <T,>(arr: T[]): T[] => {
    const res = [...arr];
    for (let i = res.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [res[i], res[j]] = [res[j], res[i]];
    }
    return res;
  };

  const handleAddDecoys = (count: number) => {
    const newDecoys = generateDummyRingMembers(count);
    setRingMembers((prev) => shuffleArray([...prev, ...newDecoys]));
  };

  const handleAddCustomMember = () => {
    setMemberError('');
    const cleaned = newMemberPub.trim().toLowerCase();
    if (!cleaned || cleaned.length !== 64) {
      setMemberError('有効な64文字のEd25519公開鍵Hexを入力してください');
      return;
    }
    if (ringMembers.some((m) => m.publicKeyHex.toLowerCase() === cleaned)) {
      setMemberError('この公開鍵はすでにリングに含まれています');
      return;
    }

    const newMember: RingMember = {
      publicKeyHex: cleaned,
      label: newMemberLabel.trim() || `メンバー ${ringMembers.length + 1}`,
      isSelf: false,
    };

    setRingMembers((prev) => shuffleArray([...prev, newMember]));
    setNewMemberPub('');
    setNewMemberLabel('');
  };

  const handleRemoveMember = (pubHex: string) => {
    setMemberError('');
    if (pubHex.toLowerCase() === myKeyPair.publicKeyHex.toLowerCase()) {
      setMemberError('自身の公開鍵をリングから削除することはできません');
      return;
    }
    setRingMembers((prev) => prev.filter((m) => m.publicKeyHex.toLowerCase() !== pubHex.toLowerCase()));
  };

  const handleSignFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      const sha256Hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      setSignFile({
        name: file.name,
        size: file.size,
        bytes: new Uint8Array(buf),
        sha256Hex,
      });
      setSignError('');
    } catch (err: any) {
      setSignError(`ファイル読込エラー: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleVerifyFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      setVerifyFile({
        name: file.name,
        size: file.size,
        bytes: new Uint8Array(buf),
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleSign = () => {
    setSignError('');
    setGeneratedSignature(null);

    if (!myKeyPair.secretKeyHex || !myKeyPair.publicKeyHex) {
      setSignError('署名者の鍵ペアが設定されていません。「暗号鍵生成」ツールで生成してください');
      return;
    }

    if (signTargetType === 'text' && !signMessage.trim()) {
      setSignError('署名対象のメッセージを入力してください');
      return;
    }

    if (signTargetType === 'file' && !signFile) {
      setSignError('署名対象のファイルを選択してください');
      return;
    }

    if (ringMembers.length < 2) {
      setSignError('リング署名には最低2名以上（あなた + 1名以上のメンバー/おとり）が必要です');
      return;
    }

    setIsSigning(true);
    try {
      const publicKeys = ringMembers.map((m) => m.publicKeyHex);
      const pkg =
        signTargetType === 'file' && signFile
          ? createRingSignature(signFile.bytes, publicKeys, myKeyPair.secretKeyHex, {
              fileName: signFile.name,
              fileSize: signFile.size,
              fileSha256Hex: signFile.sha256Hex,
            })
          : createRingSignature(signMessage.trim(), publicKeys, myKeyPair.secretKeyHex);
      setGeneratedSignature(pkg);
    } catch (err: any) {
      setSignError(`リング署名作成エラー: ${err.message}`);
    } finally {
      setIsSigning(false);
    }
  };

  const handleVerify = () => {
    setVerificationResult(null);

    if (!verifyInputJson.trim()) {
      setVerificationResult({
        isValid: false,
        ringSize: 0,
        anonymityScore: '0%',
        verifiedAt: Date.now(),
        error: '検証対象のリング署名JSONを入力してください',
      });
      return;
    }

    setIsVerifying(true);
    try {
      const pkg: RingSignaturePackage = JSON.parse(verifyInputJson.trim());
      const res = verifyRingSignature(pkg, verifyFile?.bytes);
      setVerificationResult(res);
    } catch (err: any) {
      setVerificationResult({
        isValid: false,
        ringSize: 0,
        anonymityScore: 'エラー',
        verifiedAt: Date.now(),
        error: `JSON解析エラーまたは署名形式無効: ${err.message}`,
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleDownloadPackage = () => {
    if (!generatedSignature) return;
    const jsonStr = JSON.stringify(generatedSignature, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ring_signature_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-100">リング署名</h2>
              <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800 font-mono font-medium">
                Ed25519-SAG
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              グループ内の誰か1人が署名したことを証明し、署名者を特定不能にします
            </p>
          </div>
        </div>

        {/* Tab Toggle */}
        <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800 shrink-0 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('sign')}
            className={`px-3.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'sign' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileSignature className="w-3.5 h-3.5" />
            <span>署名作成</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('verify')}
            className={`px-3.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'verify' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>署名検証</span>
          </button>
        </div>
      </div>

      {/* Mode 1: Sign Tab */}
      {activeTab === 'sign' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Signer Key & Message & Decoys */}
          <div className="lg:col-span-7 space-y-5 text-xs">
            {/* My Key Box */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-indigo-400" />
                  <span>あなたの署名用鍵ペア</span>
                </div>
                {onNavigateToKeyGenerator && (
                  <button
                    type="button"
                    onClick={onNavigateToKeyGenerator}
                    className="px-2.5 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 flex items-center gap-1 text-[11px] font-semibold transition-colors"
                  >
                    <KeyRound className="w-3 h-3 text-indigo-400" />
                    <span>「暗号鍵生成」で鍵を生成</span>
                  </button>
                )}
              </div>

              {ringVaultKeys.length > 0 && (
                <div>
                  <select
                    value={selectedVaultKeyId}
                    onChange={(e) => {
                      setSelectedVaultKeyId(e.target.value);
                      const k = ringVaultKeys.find((item) => item.id === e.target.value);
                      if (k?.publicKeyPem && k?.privateKeyPem) {
                        const newKey: RingKeyPair = {
                          publicKeyHex: k.publicKeyPem,
                          secretKeyHex: k.privateKeyPem,
                          label: k.title,
                          createdAt: Date.now(),
                        };
                        setMyKeyPair(newKey);
                        initDefaultRing(newKey);
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">-- 保管庫のリング署名キーから選択 --</option>
                    {ringVaultKeys.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <div>
                  <div className="text-[11px] text-slate-400 mb-0.5 flex justify-between">
                    <span>あなたの公開鍵 (Ed25519 Hex):</span>
                    {myKeyPair.publicKeyHex && (
                      <button
                        type="button"
                        onClick={() => handleCopy(myKeyPair.publicKeyHex, 'myPub')}
                        className="text-indigo-400 hover:text-indigo-300 flex items-center gap-0.5"
                      >
                        {copiedKey === 'myPub' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>コピー</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={myKeyPair.publicKeyHex}
                    onChange={(e) => {
                      const updated = { ...myKeyPair, publicKeyHex: e.target.value.trim() };
                      setMyKeyPair(updated);
                      if (updated.publicKeyHex) initDefaultRing(updated);
                    }}
                    placeholder="公開鍵Hexを入力または保管庫から選択..."
                    className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg font-mono text-[11px] text-indigo-300 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 mb-0.5 flex justify-between items-center">
                    <span>あなたの秘密鍵スカラー (Hex):</span>
                    <button
                      type="button"
                      onClick={() => setShowSecretKey(!showSecretKey)}
                      className="text-slate-400 hover:text-slate-200 flex items-center gap-1 text-[11px]"
                    >
                      {showSecretKey ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      <span>{showSecretKey ? '隠す' : '表示'}</span>
                    </button>
                  </div>
                  <input
                    type={showSecretKey ? 'text' : 'password'}
                    value={myKeyPair.secretKeyHex}
                    onChange={(e) => setMyKeyPair({ ...myKeyPair, secretKeyHex: e.target.value.trim() })}
                    placeholder="秘密鍵Hexを入力または保管庫から選択..."
                    className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg font-mono text-[11px] text-rose-300 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* Message or File Target Box */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-semibold text-slate-200">
                  署名対象
                </label>
                <div className="flex items-center gap-2">
                  {signTargetType === 'text' && (
                    <FileLoaderButton
                      mode="text"
                      label="テキスト読込"
                      onFileLoaded={(content) => setSignMessage(content)}
                    />
                  )}
                  <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setSignTargetType('text');
                        setSignError('');
                      }}
                      className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1 ${
                        signTargetType === 'text' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FileText className="w-3 h-3" />
                      <span>テキスト</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSignTargetType('file');
                        setSignError('');
                      }}
                      className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1 ${
                        signTargetType === 'file' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FileLock className="w-3 h-3" />
                      <span>ファイル</span>
                    </button>
                  </div>
                </div>
              </div>

              {signTargetType === 'text' ? (
                <textarea
                  value={signMessage}
                  onChange={(e) => setSignMessage(e.target.value)}
                  rows={4}
                  placeholder="匿名で証明したいメッセージを入力..."
                  className="w-full p-3 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 font-sans focus:outline-none focus:border-indigo-500 leading-relaxed text-xs"
                />
              ) : (
                <>
                  <input
                    ref={signFileInputRef}
                    type="file"
                    onChange={handleSignFileChange}
                    className="hidden"
                  />
                  <div
                    onClick={() => signFileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-800 hover:border-indigo-500/50 bg-slate-950 rounded-xl p-5 text-center cursor-pointer transition-colors"
                  >
                    <Upload className="w-7 h-7 text-slate-500 mx-auto mb-2" />
                    {signFile ? (
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-slate-200">{signFile.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {(signFile.size / 1024).toFixed(1)} KB ({signFile.size.toLocaleString()} bytes)
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono truncate max-w-full">
                          SHA-256: {signFile.sha256Hex}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div className="text-xs text-slate-300 font-medium">匿名署名するファイルを選択</div>
                        <div className="text-[11px] text-slate-500 mt-1">
                          ファイルの全バイト列に対して匿名リング署名を生成
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Ring Members Configuration */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-indigo-400" />
                    <span>リング構成メンバー (計 {ringMembers.length} 名)</span>
                  </h3>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    おとり人数が多いほど匿名確率が上がります (特定確率: 1/{ringMembers.length})
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAddDecoys(3)}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] font-medium transition-colors"
                  >
                    +3名おとり追加
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddDecoys(5)}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] font-medium transition-colors"
                  >
                    +5名おとり追加
                  </button>
                </div>
              </div>

              {/* Members List */}
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {ringMembers.map((member, idx) => (
                  <div
                    key={member.publicKeyHex + idx}
                    className={`flex items-center justify-between p-2 rounded-lg border text-[11px] ${
                      member.isSelf
                        ? 'bg-indigo-950/40 border-indigo-700/60 text-indigo-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className="font-mono text-slate-500 w-4">{idx + 1}.</span>
                      <span className="font-medium truncate max-w-[130px]">{member.label}</span>
                      <span className="font-mono text-slate-400 truncate max-w-[200px]">
                        {member.publicKeyHex.slice(0, 16)}...{member.publicKeyHex.slice(-8)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {member.isSelf ? (
                        <span className="px-1.5 py-0.5 bg-indigo-900/60 text-indigo-300 rounded text-[10px] font-semibold">
                          あなた
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.publicKeyHex)}
                          className="text-slate-500 hover:text-rose-400 p-1"
                          title="リングから削除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-slate-800 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newMemberLabel}
                  onChange={(e) => setNewMemberLabel(e.target.value)}
                  placeholder="ラベル (例: 同僚A)"
                  className="w-full sm:w-28 p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  value={newMemberPub}
                  onChange={(e) => setNewMemberPub(e.target.value)}
                  placeholder="追加するEd25519公開鍵Hex (64文字)..."
                  className="flex-1 p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 font-mono text-xs focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleAddCustomMember}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1 shrink-0 transition-colors shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>追加</span>
                </button>
              </div>
              {memberError && (
                <div className="p-2 bg-rose-950/40 border border-rose-800/60 rounded-lg text-rose-300 text-[11px]">
                  {memberError}
                </div>
              )}
            </div>

            {signError && (
              <div className="p-3 bg-rose-950/40 border border-rose-800/60 rounded-xl text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{signError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleSign}
              disabled={
                isSigning ||
                !myKeyPair.secretKeyHex ||
                (signTargetType === 'text' ? !signMessage.trim() : !signFile)
              }
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm text-xs"
            >
              <FileSignature className="w-4 h-4" />
              <span>{isSigning ? '署名を計算中...' : 'リング署名を作成'}</span>
            </button>
          </div>

          {/* Right Column: Signature Result */}
          <div className="lg:col-span-5 space-y-4 text-xs">
            {generatedSignature ? (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                  <div className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                    <Check className="w-4 h-4" />
                    <span>リング署名作成完了</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopy(JSON.stringify(generatedSignature, null, 2), 'sigJson')}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded flex items-center gap-1 text-[11px]"
                    >
                      {copiedKey === 'sigJson' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>コピー</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadPackage}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded flex items-center gap-1 text-[11px]"
                    >
                      <Download className="w-3 h-3" />
                      <span>保存</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2 p-3 bg-slate-950 border border-slate-800 rounded-xl">
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-slate-400">リング規模:</span>
                    <span className="font-mono font-bold text-indigo-300">{generatedSignature.ring.length} 名</span>
                  </div>
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-slate-400">特定確率:</span>
                    <span className="font-mono font-bold text-emerald-400">
                      1 / {generatedSignature.ring.length} ({((1 / generatedSignature.ring.length) * 100).toFixed(1)}%)
                    </span>
                  </div>
                </div>

                <div>
                  <span className="text-[11px] font-semibold text-slate-400 block mb-1">
                    署名パッケージ JSON
                  </span>
                  <pre className="p-3 bg-slate-950 border border-slate-800 rounded-lg font-mono text-[10px] text-slate-300 max-h-60 overflow-y-auto select-all whitespace-pre-wrap break-all leading-normal">
                    {JSON.stringify(generatedSignature, null, 2)}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="bg-slate-900/50 border border-dashed border-slate-800 rounded-xl p-8 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-600 mx-auto" />
                <div className="text-slate-400 font-semibold text-xs">署名が未生成です</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mode 2: Verify Tab */}
      {activeTab === 'verify' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
          <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <h3 className="font-semibold text-slate-200">検証用 署名パッケージ (JSON)</h3>
              <div className="flex items-center gap-2">
                <FileLoaderButton
                  mode="text"
                  label="JSONファイル読込"
                  accept=".json"
                  onFileLoaded={(content) => setVerifyInputJson(content.trim())}
                />
                {generatedSignature && (
                  <button
                    type="button"
                    onClick={() => setVerifyInputJson(JSON.stringify(generatedSignature, null, 2))}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300"
                  >
                    生成済み署名を貼り付け
                  </button>
                )}
              </div>
            </div>

            <textarea
              value={verifyInputJson}
              onChange={(e) => setVerifyInputJson(e.target.value)}
              rows={10}
              placeholder="リング署名パッケージ JSON を貼り付けてください..."
              className="w-full p-3 bg-slate-950 border border-slate-800 rounded-lg font-mono text-[11px] text-slate-200 focus:outline-none focus:border-indigo-500 leading-normal"
            />

            {parsedVerifyPkg?.targetType === 'file' && (
              <div className="p-3.5 bg-slate-950 border border-indigo-500/40 rounded-xl space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-indigo-300">
                    検証対象ファイルを選択
                  </span>
                  {parsedVerifyPkg.fileName && (
                    <span className="font-mono text-[11px] text-slate-400">
                      対象: {parsedVerifyPkg.fileName}
                    </span>
                  )}
                </div>
                <input
                  ref={verifyFileInputRef}
                  type="file"
                  onChange={handleVerifyFileChange}
                  className="hidden"
                />
                <div
                  onClick={() => verifyFileInputRef.current?.click()}
                  className="border border-dashed border-slate-700 hover:border-indigo-500/60 bg-slate-900/60 rounded-lg p-3.5 text-center cursor-pointer transition-colors"
                >
                  {verifyFile ? (
                    <div className="text-xs text-emerald-300 font-medium">
                      {verifyFile.name} ({verifyFile.size.toLocaleString()} bytes)
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400">
                      クリックして検証対象の元ファイルを選択
                    </div>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleVerify}
              disabled={isVerifying}
              className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm text-xs"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isVerifying ? '検証中...' : '署名を検証'}</span>
            </button>
          </div>

          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="font-semibold text-slate-200 pb-2 border-b border-slate-800">
              検証結果
            </h3>

            {verificationResult ? (
              <div className="space-y-4">
                {verificationResult.isValid ? (
                  <div className="p-4 bg-emerald-950/30 border border-emerald-700/60 rounded-xl space-y-1.5">
                    <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>署名検証成功</span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      リングに含まれる <strong>{verificationResult.ringSize} 名のうち1名</strong> による署名であることを確認しました。
                    </p>
                  </div>
                ) : (
                  <div className="p-4 bg-rose-950/30 border border-rose-700/60 rounded-xl space-y-1.5">
                    <div className="flex items-center gap-2 text-rose-400 font-bold text-xs">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>署名検証失敗</span>
                    </div>
                    <p className="text-[11px] text-rose-200 leading-relaxed">
                      {verificationResult.error || 'メッセージまたは公開鍵が一致しません。'}
                    </p>
                  </div>
                )}

                <div className="space-y-2 p-3 bg-slate-950 border border-slate-800 rounded-xl">
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-slate-400">リングサイズ:</span>
                    <span className="font-mono font-bold text-slate-200">{verificationResult.ringSize} 名</span>
                  </div>
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-slate-400">署名者特定確率:</span>
                    <span className="font-mono font-bold text-indigo-300">
                      {verificationResult.isValid && verificationResult.ringSize > 0
                        ? `1 / ${verificationResult.ringSize} (${((1 / verificationResult.ringSize) * 100).toFixed(1)}%)`
                        : '0%'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-slate-400">匿名性スコア:</span>
                    <span className="font-semibold text-emerald-400">{verificationResult.anonymityScore}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-lg space-y-1">
                <ShieldAlert className="w-8 h-8 mx-auto text-slate-600" />
                <div className="text-slate-400 font-medium">検証が未実行です</div>
                <div className="text-[11px] text-slate-500">左側に署名JSONを入力して検証を実行してください</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
