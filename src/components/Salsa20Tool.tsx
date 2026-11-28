import React, { useState, useRef } from 'react';
import {
  encryptSalsaText,
  decryptSalsaText,
  encryptSalsaFile,
  decryptSalsaFile,
  SalsaVariant,
} from '../utils/salsaUtils';
import { KeyVaultFile } from '../types/crypto';
import { FileLoaderButton } from './FileLoaderButton';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';
import {
  Lock,
  Unlock,
  Copy,
  Check,
  Eye,
  EyeOff,
  Sparkles,
  FileText,
  FileLock,
  Upload,
  Download,
  CheckCircle2,
} from 'lucide-react';
import { hexToBuffer } from '../utils/cryptoUtils';

interface Props {
  vault?: KeyVaultFile;
  onNavigateToKeyGenerator?: () => void;
}

export const Salsa20Tool: React.FC<Props> = ({ vault, onNavigateToKeyGenerator }) => {
  const [action, setAction] = useState<'encrypt' | 'decrypt'>('encrypt');
  const [targetType, setTargetType] = useState<'text' | 'file'>('text');
  const [variant, setVariant] = useState<SalsaVariant>('xsalsa20-poly1305');
  const [keyInputType, setKeyInputType] = useState<'password' | 'raw'>('password');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rawKeyHex, setRawKeyHex] = useState('');

  // Text Input & Output
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [generatedKeyHex, setGeneratedKeyHex] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  // File Input & Output
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    size: number;
    mimeType: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [fileResult, setFileResult] = useState<{
    filename: string;
    size: number;
    downloadUrl: string;
    rawKeyHex: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleGenerateRandomKey = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    setRawKeyHex(hex);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setSelectedFile({
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        buffer: ev.target?.result as ArrayBuffer,
      });
      setFileResult(null);
      setErrorMsg('');
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleExecute = async () => {
    setErrorMsg('');
    setOutputText('');
    setFileResult(null);
    setGeneratedKeyHex('');

    if (targetType === 'text' && !inputText.trim()) {
      setErrorMsg('入力テキストを入力してください');
      return;
    }

    if (targetType === 'file' && !selectedFile) {
      setErrorMsg('対象ファイルを選択してください');
      return;
    }

    if (keyInputType === 'password' && !password.trim()) {
      setErrorMsg('パスワードを入力してください');
      return;
    }

    if (keyInputType === 'raw' && !rawKeyHex.trim()) {
      setErrorMsg('32バイト (64文字) の16進数鍵を入力してください');
      return;
    }

    setIsProcessing(true);
    try {
      let rawKeyBytes: Uint8Array | undefined;
      if (keyInputType === 'raw') {
        const cleanHex = rawKeyHex.replace(/\s+/g, '');
        if (cleanHex.length !== 64) {
          throw new Error('生鍵は64文字の16進数 (256ビット) である必要があります');
        }
        rawKeyBytes = new Uint8Array(hexToBuffer(cleanHex));
      }

      if (targetType === 'text') {
        if (action === 'encrypt') {
          const res = await encryptSalsaText(inputText, {
            password: keyInputType === 'password' ? password : undefined,
            rawKey: rawKeyBytes,
            variant,
          });
          setOutputText(res.resultText);
          setGeneratedKeyHex(res.rawKeyHex);
        } else {
          const decrypted = await decryptSalsaText(inputText, {
            password: keyInputType === 'password' ? password : undefined,
            rawKey: rawKeyBytes,
          });
          setOutputText(decrypted);
        }
      } else if (selectedFile) {
        if (action === 'encrypt') {
          const res = await encryptSalsaFile(
            selectedFile.buffer,
            selectedFile.name,
            selectedFile.mimeType,
            {
              password: keyInputType === 'password' ? password : undefined,
              rawKey: rawKeyBytes,
              variant,
            }
          );
          const copy = new Uint8Array(res.outBuffer.byteLength);
          copy.set(new Uint8Array(res.outBuffer));
          const blob = new Blob([copy], { type: 'application/octet-stream' });
          const downloadUrl = URL.createObjectURL(blob);
          setFileResult({
            filename: res.outFilename,
            size: res.outBuffer.byteLength,
            downloadUrl,
            rawKeyHex: res.rawKeyHex,
          });
          setGeneratedKeyHex(res.rawKeyHex);
        } else {
          const res = await decryptSalsaFile(selectedFile.buffer, {
            password: keyInputType === 'password' ? password : undefined,
            rawKey: rawKeyBytes,
          });
          const copy = new Uint8Array(res.data.length);
          copy.set(res.data);
          const blob = new Blob([copy], { type: res.mimeType || 'application/octet-stream' });
          const downloadUrl = URL.createObjectURL(blob);
          setFileResult({
            filename: res.filename,
            size: res.data.byteLength,
            downloadUrl,
            rawKeyHex: '',
          });
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || '暗号処理に失敗しました');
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
    const isEncrypt = action === 'encrypt';
    const blob = new Blob([outputText], {
      type: isEncrypt ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isEncrypt ? `salsa20_encrypted_${Date.now()}.json` : `salsa20_decrypted_${Date.now()}.txt`;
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
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                Salsa20 / XSalsa20-Poly1305 暗号化
                <span className="text-xs px-2 py-0.5 rounded font-mono font-medium bg-indigo-950 text-indigo-300 border border-indigo-800">
                  eSTREAM / NaCl
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Salsa20 / XSalsa20 / NaCl crypto_secretbox 互換のストリーム・AEAD暗号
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
              <FileLock className="w-3.5 h-3.5" />
              <span>ファイル</span>
            </button>
          </div>

          {/* Action Toggle */}
          <div className="flex bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setAction('encrypt');
                setOutputText('');
                setFileResult(null);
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
                setFileResult(null);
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

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Panel: Settings & Inputs */}
        <div className="lg:col-span-7 space-y-4">
          {/* Variant Selector */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <label className="block text-xs font-semibold text-slate-200">暗号化バリアント選択</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <label
                className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  variant === 'xsalsa20-poly1305'
                    ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="salsaVariant"
                  checked={variant === 'xsalsa20-poly1305'}
                  onChange={() => setVariant('xsalsa20-poly1305')}
                  className="sr-only"
                />
                <span className="font-semibold block text-[11px]">XSalsa20-Poly1305</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">AEAD 認証暗号 (推奨)</span>
              </label>

              <label
                className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  variant === 'xsalsa20'
                    ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="salsaVariant"
                  checked={variant === 'xsalsa20'}
                  onChange={() => setVariant('xsalsa20')}
                  className="sr-only"
                />
                <span className="font-semibold block text-[11px]">XSalsa20</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">24B 拡張Nonce</span>
              </label>

              <label
                className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  variant === 'salsa20'
                    ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="salsaVariant"
                  checked={variant === 'salsa20'}
                  onChange={() => setVariant('salsa20')}
                  className="sr-only"
                />
                <span className="font-semibold block text-[11px]">Salsa20</span>
                <span className="text-[10px] text-slate-500 block mt-0.5">8B オリジナルeSTREAM</span>
              </label>
            </div>
          </div>

          {/* Key Input */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-200">暗号鍵の指定方法</label>
              <div className="flex rounded bg-slate-950 p-0.5 border border-slate-800 text-[11px]">
                <button
                  type="button"
                  onClick={() => setKeyInputType('password')}
                  className={`px-2.5 py-0.5 rounded transition-colors ${
                    keyInputType === 'password'
                      ? 'bg-indigo-600 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  パスワード (PBKDF2)
                </button>
                <button
                  type="button"
                  onClick={() => setKeyInputType('raw')}
                  className={`px-2.5 py-0.5 rounded transition-colors ${
                    keyInputType === 'raw'
                      ? 'bg-indigo-600 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  256bit 生鍵 (Hex)
                </button>
              </div>
            </div>

            {keyInputType === 'password' ? (
              <div>
                <label className="block text-slate-400 text-xs mb-1">パスワード</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="任意のパスワードを入力..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono pr-9"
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
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs gap-2">
                  <label className="text-slate-400">256bit 16進数鍵 (64文字)</label>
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
                      <span>乱数鍵を自動生成</span>
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={rawKeyHex}
                  onChange={(e) => setRawKeyHex(e.target.value)}
                  placeholder="例: e2b6d0... (64文字)"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>
            )}
          </div>

          {/* Input Section */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            {targetType === 'text' ? (
              <>
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-slate-200">
                    {action === 'encrypt' ? '平文メッセージ' : '暗号化パッケージ (JSON)'}
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500 font-mono">{inputText.length} 文字</span>
                    <FileLoaderButton
                      mode="text"
                      label="ファイル読込"
                      onFileLoaded={(content) => setInputText(content)}
                    />
                  </div>
                </div>
                <textarea
                  rows={6}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={
                    action === 'encrypt'
                      ? '暗号化したいメッセージを入力...'
                      : 'Salsa20 暗号化パッケージ (JSON) を貼り付け...'
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono resize-y"
                />
              </>
            ) : (
              <>
                <label className="block text-xs font-semibold text-slate-200">
                  {action === 'encrypt' ? '暗号化するファイル' : '復号するファイル (.salsa20 / .json)'}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-800 hover:border-indigo-500/50 bg-slate-950 rounded-xl p-6 text-center cursor-pointer transition-colors"
                >
                  <Upload className="w-8 h-8 text-slate-500 mx-auto mb-2" />
                  {selectedFile ? (
                    <div>
                      <div className="text-xs font-semibold text-slate-200">{selectedFile.name}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                        {(selectedFile.size / 1024).toFixed(1)} KB ({selectedFile.size.toLocaleString()} bytes)
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-xs text-slate-300 font-medium">ファイルを選択</div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        {action === 'encrypt'
                          ? '画像・PDF・ZIPなど任意のバイナリファイルに対応'
                          : 'Salsa20 で暗号化された .salsa20 または JSON ファイル'}
                      </div>
                    </div>
                  )}
                </div>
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
                    ? 'ファイルを暗号化'
                    : 'ファイルを復号'
                  : action === 'encrypt'
                  ? 'Salsa20 暗号化を実行'
                  : 'Salsa20 復号を実行'}
              </span>
            </button>
          </div>
        </div>

        {/* Right Panel: Output */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="text-xs font-semibold text-slate-200">
                {targetType === 'file'
                  ? 'ファイル処理結果'
                  : action === 'encrypt'
                  ? '暗号化結果 (JSON)'
                  : '復号された平文'}
              </h3>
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
                <div className="space-y-3">
                  <textarea
                    readOnly
                    rows={10}
                    value={outputText}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs text-indigo-300 font-mono resize-y focus:outline-none"
                  />

                  {generatedKeyHex && (
                    <div className="p-2.5 bg-slate-950/80 border border-slate-800 rounded-lg space-y-1 text-xs">
                      <span className="text-[10px] text-slate-400 font-medium block">
                        導出された生鍵 (256bit Hex):
                      </span>
                      <div className="font-mono text-[11px] text-slate-300 break-all select-all">
                        {generatedKeyHex}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-lg space-y-2">
                  <Lock className="w-8 h-8 mx-auto text-slate-600 opacity-60" />
                  <div className="text-xs">左のパネルで入力して実行すると結果が表示されます</div>
                </div>
              )
            ) : fileResult ? (
              <div className="space-y-3">
                <div className="p-4 bg-slate-950 border border-emerald-700/50 rounded-xl space-y-3">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {fileResult.filename}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {(fileResult.size / 1024).toFixed(1)} KB ({fileResult.size.toLocaleString()} bytes)
                      </div>
                    </div>
                  </div>
                  <a
                    href={fileResult.downloadUrl}
                    download={fileResult.filename}
                    className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ダウンロード</span>
                  </a>
                </div>

                {fileResult.rawKeyHex && (
                  <div className="p-2.5 bg-slate-950/80 border border-slate-800 rounded-lg space-y-1 text-xs">
                    <span className="text-[10px] text-slate-400 font-medium block">
                      使用された生鍵 (256bit Hex):
                    </span>
                    <div className="font-mono text-[11px] text-slate-300 break-all select-all">
                      {fileResult.rawKeyHex}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-lg space-y-2">
                <FileLock className="w-8 h-8 mx-auto text-slate-600 opacity-60" />
                <div className="text-xs">ファイルを選択して実行するとダウンロードリンクが生成されます</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* External Library & Network Specs */}
      <FeatureLibraryBadge
        library="@noble/ciphers (salsa20, xsalsa20, xsalsa20poly1305)"
        hasNetwork={false}
        networkDetails="通信なし (100% ブラウザ内ローカル処理・完全オフライン)"
      />
    </div>
  );
};
