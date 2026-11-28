import React, { useState, useRef } from 'react';
import {
  encryptFpeText,
  decryptFpeText,
  FpeAlphabetType,
} from '../utils/fpeUtils';
import { KeyVaultFile } from '../types/crypto';
import { FileLoaderButton } from './FileLoaderButton';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';
import {
  Lock,
  Unlock,
  Copy,
  Check,
  CreditCard,
  Hash,
  Sparkles,
  FileText,
  Upload,
  Download,
  CheckCircle2,
  Files,
} from 'lucide-react';
import { hexToBuffer } from '../utils/cryptoUtils';

interface Props {
  vault?: KeyVaultFile;
  onNavigateToKeyGenerator?: () => void;
}

export const FpeTool: React.FC<Props> = ({ vault, onNavigateToKeyGenerator }) => {
  const [action, setAction] = useState<'encrypt' | 'decrypt'>('encrypt');
  const [targetType, setTargetType] = useState<'text' | 'file'>('text');
  const [alphabetType, setAlphabetType] = useState<FpeAlphabetType>('digits');
  const [inputText, setInputText] = useState('4532-8419-2049-5831');
  const [tweak, setTweak] = useState('user-context-2026');
  const [rawKeyHex, setRawKeyHex] = useState(
    '2b7e151628aed2a6abf7158809cf4f3c2b7e151628aed2a6abf7158809cf4f3c'
  );

  const [outputText, setOutputText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  // File Batch Mode State
  const [fpeFile, setFpeFile] = useState<{
    name: string;
    size: number;
    text: string;
  } | null>(null);
  const [skipHeaderLine, setSkipHeaderLine] = useState(false);
  const [fpeFileResult, setFpeFileResult] = useState<{
    filename: string;
    totalLines: number;
    processedCount: number;
    skippedCount: number;
    preview: string;
    downloadUrl: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleGenerateRandomKey = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    setRawKeyHex(hex);
  };

  const handleApplyPreset = (
    text: string,
    type: FpeAlphabetType,
    tweakVal: string
  ) => {
    setTargetType('text');
    setInputText(text);
    setAlphabetType(type);
    setTweak(tweakVal);
    setOutputText('');
    setErrorMsg('');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const buf = ev.target?.result as ArrayBuffer;
      const text = new TextDecoder('utf-8').decode(buf);
      setFpeFile({
        name: file.name,
        size: file.size,
        text,
      });
      setFpeFileResult(null);
      setErrorMsg('');
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleExecute = () => {
    setErrorMsg('');
    setOutputText('');
    setFpeFileResult(null);

    const cleanKeyHex = rawKeyHex.replace(/\s+/g, '');
    if (cleanKeyHex.length !== 32 && cleanKeyHex.length !== 48 && cleanKeyHex.length !== 64) {
      setErrorMsg('AES-FF1 鍵は 128/192/256 ビット (32/48/64文字の16進数) である必要があります');
      return;
    }

    if (targetType === 'text' && !inputText.trim()) {
      setErrorMsg('対象データを入力してください');
      return;
    }

    if (targetType === 'file' && !fpeFile) {
      setErrorMsg('処理対象のテキスト・CSVファイルを選択してください');
      return;
    }

    setIsProcessing(true);
    try {
      const keyBytes = new Uint8Array(hexToBuffer(cleanKeyHex));
      const tweakVal = tweak.trim() || undefined;

      if (targetType === 'text') {
        if (action === 'encrypt') {
          const res = encryptFpeText(
            inputText.trim(),
            keyBytes,
            alphabetType,
            undefined,
            tweakVal
          );
          setOutputText(res.formattedCiphertext);
        } else {
          const decrypted = decryptFpeText(
            inputText.trim(),
            keyBytes,
            alphabetType,
            undefined,
            tweakVal
          );
          setOutputText(decrypted);
        }
      } else if (fpeFile) {
        const lineEnding = fpeFile.text.includes('\r\n') ? '\r\n' : '\n';
        const lines = fpeFile.text.split(/\r?\n/);
        const processedLines: string[] = [];
        let processedCount = 0;
        let skippedCount = 0;

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if ((i === 0 && skipHeaderLine) || !line.trim()) {
            processedLines.push(line);
            skippedCount++;
            continue;
          }
          try {
            if (action === 'encrypt') {
              const res = encryptFpeText(
                line.trim(),
                keyBytes,
                alphabetType,
                undefined,
                tweakVal
              );
              processedLines.push(res.formattedCiphertext);
            } else {
              const dec = decryptFpeText(
                line.trim(),
                keyBytes,
                alphabetType,
                undefined,
                tweakVal
              );
              processedLines.push(dec);
            }
            processedCount++;
          } catch (lineErr: any) {
            throw new Error(`${i + 1}行目 ("${line.slice(0, 30)}"): ${lineErr.message}`);
          }
        }

        const outStr = processedLines.join(lineEnding);
        const blob = new Blob([outStr], { type: 'text/plain;charset=utf-8' });
        const downloadUrl = URL.createObjectURL(blob);
        const dotIdx = fpeFile.name.lastIndexOf('.');
        const base = dotIdx > 0 ? fpeFile.name.slice(0, dotIdx) : fpeFile.name;
        const ext = dotIdx > 0 ? fpeFile.name.slice(dotIdx) : '.txt';
        const outName = `${base}.${action === 'encrypt' ? 'fpe' : 'dec'}${ext}`;

        setFpeFileResult({
          filename: outName,
          totalLines: lines.length,
          processedCount,
          skippedCount,
          preview: processedLines.slice(0, 10).join('\n'),
          downloadUrl,
        });
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'FPE処理に失敗しました');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCopy = () => {
    if (!outputText) return;
    navigator.clipboard.writeText(outputText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadOutputText = () => {
    if (!outputText) return;
    const blob = new Blob([outputText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = action === 'encrypt' ? `fpe_encrypted_${Date.now()}.txt` : `fpe_decrypted_${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/10 text-indigo-400 rounded-lg border border-indigo-500/20">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                フォーマット維持暗号 (FPE / FF1)
                <span className="text-xs px-2 py-0.5 rounded font-mono font-medium bg-indigo-950 text-indigo-300 border border-indigo-800">
                  NIST SP 800-38G
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                元の桁数・文字種・区切り記号をそのまま保持するトークナイゼーション暗号
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Target Type Toggle */}
          <div className="flex bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setTargetType('text');
                setErrorMsg('');
              }}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                targetType === 'text' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>テキスト</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTargetType('file');
                setErrorMsg('');
              }}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                targetType === 'file' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Files className="w-3.5 h-3.5" />
              <span>ファイル一括</span>
            </button>
          </div>

          {/* Action Toggle */}
          <div className="flex bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setAction('encrypt');
                setOutputText('');
                setFpeFileResult(null);
                setErrorMsg('');
              }}
              className={`px-4 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                action === 'encrypt' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>暗号化</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAction('decrypt');
                setOutputText('');
                setFpeFileResult(null);
                setErrorMsg('');
              }}
              className={`px-4 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                action === 'decrypt' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>復号</span>
            </button>
          </div>
        </div>
      </div>

      {/* Preset Buttons */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
        <label className="text-xs font-semibold text-slate-300 block">
          フォーマット例・プリセット:
        </label>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() =>
              handleApplyPreset(
                '4532-8419-2049-5831',
                'digits',
                'card-pan-mask'
              )
            }
            className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-200 transition-colors flex items-center gap-1.5"
          >
            <CreditCard className="w-3.5 h-3.5 text-indigo-400" />
            <span>クレジットカード 16桁</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleApplyPreset('1234-5678-9012', 'digits', 'my-number-tweak')
            }
            className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-200 transition-colors flex items-center gap-1.5"
          >
            <Hash className="w-3.5 h-3.5 text-emerald-400" />
            <span>マイナンバー 12桁</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleApplyPreset('090-1234-5678', 'digits', 'phone-tweak')
            }
            className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-200 transition-colors flex items-center gap-1.5"
          >
            <Hash className="w-3.5 h-3.5 text-amber-400" />
            <span>携帯電話番号 11桁</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleApplyPreset('EMP-8492-AX', 'alphanumeric', 'employee-id')
            }
            className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-200 transition-colors flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5 text-sky-400" />
            <span>英数字社員ID (Radix 62)</span>
          </button>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Panel */}
        <div className="lg:col-span-7 space-y-4">
          {/* Alphabet Selection */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <label className="block text-xs font-semibold text-slate-200">
              対象文字種
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label
                className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  alphabetType === 'digits'
                    ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="fpeAlphabet"
                  checked={alphabetType === 'digits'}
                  onChange={() => setAlphabetType('digits')}
                  className="sr-only"
                />
                <span className="font-semibold block text-[11px]">数字のみ (0-9, Radix 10)</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">カード番号、電話番号、マイナンバー</span>
              </label>

              <label
                className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  alphabetType === 'alphanumeric'
                    ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="fpeAlphabet"
                  checked={alphabetType === 'alphanumeric'}
                  onChange={() => setAlphabetType('alphanumeric')}
                  className="sr-only"
                />
                <span className="font-semibold block text-[11px]">英数字大小 (Radix 62)</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">0-9, a-z, A-Z (社員番号、トークン)</span>
              </label>

              <label
                className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  alphabetType === 'alphanumeric-lower'
                    ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="fpeAlphabet"
                  checked={alphabetType === 'alphanumeric-lower'}
                  onChange={() => setAlphabetType('alphanumeric-lower')}
                  className="sr-only"
                />
                <span className="font-semibold block text-[11px]">英小文字＋数字 (Radix 36)</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">小文字ID、シリアル番号</span>
              </label>

              <label
                className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  alphabetType === 'hex'
                    ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="fpeAlphabet"
                  checked={alphabetType === 'hex'}
                  onChange={() => setAlphabetType('hex')}
                  className="sr-only"
                />
                <span className="font-semibold block text-[11px]">16進数 (0-9, a-f, Radix 16)</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">UUID、ハッシュ値</span>
              </label>
            </div>
          </div>

          {/* Key & Tweak Input */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs gap-2">
                <label className="text-slate-300 font-semibold">AES-FF1 鍵 (256bit Hex)</label>
                <div className="flex items-center gap-2">
                  <FileLoaderButton
                    mode="text"
                    label="読込"
                    onFileLoaded={(content) => setRawKeyHex(content.trim())}
                  />
                  <button
                    type="button"
                    onClick={handleGenerateRandomKey}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>ランダム生成</span>
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={rawKeyHex}
                onChange={(e) => setRawKeyHex(e.target.value)}
                placeholder="64文字の16進数..."
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-400 block font-medium">
                Tweak (コンテキスト識別文字列 / 任意)
              </label>
              <input
                type="text"
                value={tweak}
                onChange={(e) => setTweak(e.target.value)}
                placeholder="例: database-table-card-pan"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
              />
            </div>
          </div>

          {/* Input Data */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            {targetType === 'text' ? (
              <>
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-slate-200">
                    {action === 'encrypt' ? '暗号化するフォーマット文字列' : '復号する暗号化文字列'}
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500 font-mono">{inputText.length} 文字</span>
                    <FileLoaderButton
                      mode="text"
                      label="読込"
                      onFileLoaded={(content) => setInputText(content.trim())}
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="例: 4532-8419-2049-5831"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
                />
                <span className="text-[10px] text-slate-500 block">
                  ハイフン(-) やスペース等の区切り記号は元の位置に保持されます。
                </span>
              </>
            ) : (
              <>
                <label className="block text-xs font-semibold text-slate-200">
                  行単位で処理するテキスト / CSV ファイル
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.csv,.tsv,.log"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-800 hover:border-indigo-500/50 bg-slate-950 rounded-xl p-6 text-center cursor-pointer transition-colors"
                >
                  <Upload className="w-8 h-8 text-slate-500 mx-auto mb-2" />
                  {fpeFile ? (
                    <div>
                      <div className="text-xs font-semibold text-slate-200">{fpeFile.name}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                        {(fpeFile.size / 1024).toFixed(1)} KB ({fpeFile.text.split(/\r?\n/).length} 行)
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-xs text-slate-300 font-medium">ファイルを選択 (.txt / .csv)</div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        各行のフォーマット・桁数・記号を維持したまま一括トークン化
                      </div>
                    </div>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={skipHeaderLine}
                    onChange={(e) => setSkipHeaderLine(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>1行目をヘッダ行としてそのまま保持する</span>
                </label>
              </>
            )}

            {errorMsg && (
              <div className="p-3 bg-rose-950/40 border border-rose-800 rounded-lg text-rose-300 text-xs">
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleExecute}
              disabled={isProcessing}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold rounded-lg text-xs flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              {action === 'encrypt' ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              <span>
                {isProcessing
                  ? '処理中...'
                  : targetType === 'file'
                  ? action === 'encrypt'
                    ? 'ファイルを一括暗号化'
                    : 'ファイルを一括復号'
                  : action === 'encrypt'
                  ? 'フォーマット維持暗号化を実行'
                  : 'フォーマット復号を実行'}
              </span>
            </button>
          </div>
        </div>

        {/* Right Panel: Output */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="text-xs font-semibold text-slate-200">処理結果</h3>
              {targetType === 'text' && outputText && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'コピー完了' : 'コピー'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadOutputText}
                    className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>保存</span>
                  </button>
                </div>
              )}
            </div>

            {targetType === 'text' ? (
              outputText ? (
                <div className="space-y-4">
                  <div className="p-4 bg-slate-950 border border-indigo-500/50 rounded-xl space-y-2">
                    <span className="text-[10px] text-slate-400 block font-medium">
                      {action === 'encrypt' ? 'フォーマット維持暗号文:' : '復号結果:'}
                    </span>
                    <div className="text-lg font-mono font-bold text-indigo-300 tracking-wider break-all select-all">
                      {outputText}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg text-xs space-y-1.5 text-slate-300">
                    <div className="flex justify-between">
                      <span className="text-slate-400">入力文字数:</span>
                      <span className="font-mono">{inputText.length} 文字</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">出力文字数:</span>
                      <span className="font-mono text-emerald-400 font-bold">{outputText.length} 文字 (完全一致)</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">暗号化方式:</span>
                      <span className="font-mono">NIST SP 800-38G FF1</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-lg space-y-2">
                  <CreditCard className="w-8 h-8 mx-auto text-slate-600 opacity-60" />
                  <div className="text-xs">左のパネルで入力して実行すると結果が表示されます</div>
                </div>
              )
            ) : fpeFileResult ? (
              <div className="space-y-3">
                <div className="p-4 bg-slate-950 border border-emerald-700/50 rounded-xl space-y-3">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {fpeFileResult.filename}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        処理: {fpeFileResult.processedCount} 行 / スキップ: {fpeFileResult.skippedCount} 行
                      </div>
                    </div>
                  </div>
                  <a
                    href={fpeFileResult.downloadUrl}
                    download={fpeFileResult.filename}
                    className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>処理済みファイルをダウンロード</span>
                  </a>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 font-medium block">
                    出力プレビュー (先頭10行):
                  </span>
                  <pre className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg font-mono text-[11px] text-indigo-300 overflow-x-auto max-h-48">
                    {fpeFileResult.preview}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-lg space-y-2">
                <Files className="w-8 h-8 mx-auto text-slate-600 opacity-60" />
                <div className="text-xs">ファイルを選択して実行すると変換済みファイルをダウンロードできます</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* External Library & Network Specs */}
      <FeatureLibraryBadge
        library="@noble/ciphers (FF1 / NIST SP 800-38G)"
        hasNetwork={false}
        networkDetails="通信なし (100% ブラウザ内ローカル処理・完全オフライン)"
      />
    </div>
  );
};
