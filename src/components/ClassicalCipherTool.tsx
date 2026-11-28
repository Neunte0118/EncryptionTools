import React, { useState, useMemo } from 'react';
import {
  ClassicalCipherAlgorithm,
  AFFINE_VALID_A,
  caesarCipher,
  bruteForceCaesar,
  vigenereCipher,
  affineCipher,
  atbashCipher,
  rot47Cipher,
  railFenceCipher,
  playfairCipher,
} from '../utils/classicalCipherUtils';
import { ScrollText, Copy, Check, ArrowUpDown, Search, AlertTriangle, Download } from 'lucide-react';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';
import { FileLoaderButton } from './FileLoaderButton';

const ALGORITHMS: Array<{ id: ClassicalCipherAlgorithm; name: string; note: string }> = [
  { id: 'caesar', name: 'シーザー暗号', note: '単一換字・シフト暗号' },
  { id: 'vigenere', name: 'ヴィジュネル暗号', note: 'キーワード多表式換字' },
  { id: 'affine', name: 'アフィン暗号', note: '1次合同式 (ax + b) mod 26' },
  { id: 'atbash', name: 'アトバシュ暗号', note: 'A-Z 反転換字' },
  { id: 'rot13', name: 'ROT13', note: '13文字シフト対称変換' },
  { id: 'rot47', name: 'ROT47', note: 'ASCII印字文字全体47シフト' },
  { id: 'railfence', name: 'レールフェンス暗号', note: 'ジグザグ転置式暗号' },
  { id: 'playfair', name: 'プレイフェア暗号', note: '5×5方陣2文字換字' },
];

export const ClassicalCipherTool: React.FC = () => {
  const [algo, setAlgo] = useState<ClassicalCipherAlgorithm>('caesar');
  const [mode, setMode] = useState<'encrypt' | 'decrypt'>('encrypt');
  const [inputText, setInputText] = useState('HELLO CRYPTO WORLD');

  // Parameters
  const [caesarShift, setCaesarShift] = useState<number>(3);
  const [keyword, setKeyword] = useState<string>('SECRET');
  const [affineA, setAffineA] = useState<number>(5);
  const [affineB, setAffineB] = useState<number>(8);
  const [rails, setRails] = useState<number>(3);

  const [showBruteForce, setShowBruteForce] = useState(false);
  const [copied, setCopied] = useState(false);

  const result = useMemo(() => {
    try {
      const isDecrypt = mode === 'decrypt';
      switch (algo) {
        case 'caesar':
          return { output: caesarCipher(inputText, caesarShift, isDecrypt), error: '' };
        case 'vigenere':
          return { output: vigenereCipher(inputText, keyword, isDecrypt), error: '' };
        case 'affine':
          return { output: affineCipher(inputText, affineA, affineB, isDecrypt), error: '' };
        case 'atbash':
          return { output: atbashCipher(inputText), error: '' };
        case 'rot13':
          return { output: caesarCipher(inputText, 13, false), error: '' };
        case 'rot47':
          return { output: rot47Cipher(inputText), error: '' };
        case 'railfence': {
          const rf = railFenceCipher(inputText, rails, isDecrypt);
          return { output: rf.output, grid: rf.grid, error: '' };
        }
        case 'playfair': {
          const pf = playfairCipher(inputText, keyword, isDecrypt);
          return { output: pf.output, matrix: pf.matrix, error: '' };
        }
      }
    } catch (err: any) {
      return { output: '', error: err?.message || '変換エラー' };
    }
  }, [algo, mode, inputText, caesarShift, keyword, affineA, affineB, rails]);

  const bruteForceResults = useMemo(() => {
    if (!showBruteForce || algo !== 'caesar' || !inputText.trim()) return [];
    return bruteForceCaesar(inputText);
  }, [showBruteForce, algo, inputText]);

  const handleCopy = () => {
    if (!result.output) return;
    navigator.clipboard.writeText(result.output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const [loadedFilename, setLoadedFilename] = useState<string | null>(null);

  const handleSwapText = () => {
    if (result.output) {
      setInputText(result.output);
      setMode((prev) => (prev === 'encrypt' ? 'decrypt' : 'encrypt'));
    }
  };

  const handleDownloadOutput = () => {
    if (!result.output) return;
    const blob = new Blob([result.output], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = loadedFilename ? loadedFilename.replace(/\.[^.]+$/, '') : `classical_${algo}`;
    a.download = `${base}_${mode === 'encrypt' ? 'encrypted' : 'decrypted'}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      <FeatureLibraryBadge
        library="なし (ピュア TypeScript 実装)"
        hasNetwork={false}
        networkDetails="通信なし (ブラウザ内ローカル処理)"
      />

      <div className="bg-amber-950/30 border border-amber-800/60 rounded-lg p-3 text-xs text-amber-200 flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        <span>
          古典暗号は暗号理論の学習・解読演習用です。機密データの保護には AES-256-GCM や ChaCha20 などの現代暗号をご利用ください。
        </span>
      </div>

      {/* Algorithm Selector Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {ALGORITHMS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setAlgo(item.id);
              if (item.id !== 'caesar') setShowBruteForce(false);
            }}
            className={`p-3 rounded-lg border text-left transition-colors ${
              algo === item.id
                ? 'bg-indigo-950/60 border-indigo-500 text-slate-100'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
            }`}
          >
            <div className="text-xs font-semibold">{item.name}</div>
            <div className="text-[11px] text-slate-400 mt-0.5 truncate">{item.note}</div>
          </button>
        ))}
      </div>

      {/* Main Workspace */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {ALGORITHMS.find((a) => a.id === algo)?.name}
            </h3>
          </div>

          <div className="flex items-center gap-2">
            {algo !== 'atbash' && algo !== 'rot13' && algo !== 'rot47' && (
              <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setMode('encrypt')}
                  className={`px-3 py-1 rounded transition-colors ${
                    mode === 'encrypt' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  暗号化
                </button>
                <button
                  type="button"
                  onClick={() => setMode('decrypt')}
                  className={`px-3 py-1 rounded transition-colors ${
                    mode === 'decrypt' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  復号
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleSwapText}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
              title="出力を入力に入れ替えてモード反転"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>入出力入替</span>
            </button>
          </div>
        </div>

        {/* Parameters Row */}
        {algo === 'caesar' && (
          <div className="flex flex-wrap items-end justify-between gap-3 text-xs">
            <div className="w-44">
              <label className="block text-slate-400 mb-1">シフト量 (1〜25)</label>
              <input
                type="number"
                min={1}
                max={25}
                value={caesarShift}
                onChange={(e) => setCaesarShift(Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowBruteForce((prev) => !prev)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                showBruteForce
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>全25通り総当たり解読</span>
            </button>
          </div>
        )}

        {(algo === 'vigenere' || algo === 'playfair') && (
          <div className="text-xs">
            <label className="block text-slate-400 mb-1">キーワード (英字 A-Z)</label>
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="例: SECRET"
              className="w-full max-w-sm bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-100 font-mono uppercase focus:outline-none focus:border-indigo-500"
            />
          </div>
        )}

        {algo === 'affine' && (
          <div className="grid grid-cols-2 max-w-sm gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">乗数 a (26と互いに素)</label>
              <select
                value={affineA}
                onChange={(e) => setAffineA(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
              >
                {AFFINE_VALID_A.map((val) => (
                  <option key={val} value={val}>
                    {val}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">加算 b (0〜25)</label>
              <input
                type="number"
                min={0}
                max={25}
                value={affineB}
                onChange={(e) => setAffineB(Math.max(0, Math.min(25, Number(e.target.value) || 0)))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        )}

        {algo === 'railfence' && (
          <div className="w-44 text-xs">
            <label className="block text-slate-400 mb-1">レール数 (2〜12)</label>
            <input
              type="number"
              min={2}
              max={12}
              value={rails}
              onChange={(e) => setRails(Math.max(2, Math.min(12, Number(e.target.value) || 2)))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
            />
          </div>
        )}

        {/* Input / Output */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-slate-400 font-medium">
                入力テキスト {loadedFilename ? `(${loadedFilename})` : ''}
              </label>
              <FileLoaderButton
                mode="text"
                label="ファイルから読込"
                onFileLoaded={(content, _buf, name) => {
                  setInputText(content);
                  setLoadedFilename(name || null);
                }}
              />
            </div>
            <textarea
              rows={5}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="変換するテキストを入力またはファイルを読込"
              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-slate-400 font-medium">変換結果</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadOutput}
                  disabled={!result.output}
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40"
                >
                  <Download className="w-3 h-3" />
                  <span>保存</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!result.output}
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'コピー済' : 'コピー'}</span>
                </button>
              </div>
            </div>
            {result.error ? (
              <div className="p-3 bg-rose-950/60 border border-rose-800 rounded-lg text-rose-200">
                {result.error}
              </div>
            ) : (
              <textarea
                rows={5}
                readOnly
                value={result.output}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-emerald-300 focus:outline-none select-all"
              />
            )}
          </div>
        </div>

        {/* Visualization: Playfair 5x5 Matrix */}
        {algo === 'playfair' && 'matrix' in result && result.matrix && (
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="text-xs font-medium text-slate-400">5×5 鍵方陣 (I / J 統合)</div>
            <div className="inline-grid grid-cols-5 gap-1.5 bg-slate-950 p-3 rounded-lg border border-slate-800">
              {result.matrix.flat().map((cell, idx) => (
                <div
                  key={idx}
                  className="w-8 h-8 rounded bg-slate-900 border border-slate-800 flex items-center justify-center font-mono text-xs font-bold text-indigo-300"
                >
                  {cell}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Visualization: Rail Fence Grid */}
        {algo === 'railfence' && 'grid' in result && result.grid && result.grid.length > 0 && inputText.length <= 60 && (
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="text-xs font-medium text-slate-400">レール配置図</div>
            <div className="overflow-x-auto bg-slate-950 p-3 rounded-lg border border-slate-800">
              <div className="space-y-1 font-mono text-xs min-w-max">
                {result.grid.map((row, rIdx) => (
                  <div key={rIdx} className="flex gap-1">
                    {row.map((cell, cIdx) => (
                      <span
                        key={cIdx}
                        className={`w-5 h-5 flex items-center justify-center rounded ${
                          cell ? 'bg-indigo-950 text-indigo-300 border border-indigo-800/70' : 'text-slate-700'
                        }`}
                      >
                        {cell || '·'}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Caesar Brute Force */}
        {showBruteForce && algo === 'caesar' && bruteForceResults.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-slate-800">
            <div className="text-xs font-semibold text-slate-200">
              シーザー暗号 総当たり候補（英語頻度スコア順）
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
              {bruteForceResults.map((cand, idx) => (
                <div
                  key={cand.shift}
                  className={`flex items-center justify-between gap-3 p-2 rounded border text-xs ${
                    idx === 0
                      ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-indigo-300 shrink-0">
                      shift -{cand.shift}
                    </span>
                    <span className="font-mono truncate">{cand.text}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    score: {cand.score}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
