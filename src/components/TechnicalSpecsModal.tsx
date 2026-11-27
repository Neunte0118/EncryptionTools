import React from 'react';
import {
  ShieldCheck,
  WifiOff,
  Globe,
  Layers,
  X,
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

interface FeatureSpec {
  category: string;
  name: string;
  library: string;
  hasNetwork: boolean;
  networkDetails: string;
  description: string;
}

export const TECHNICAL_SPECS: FeatureSpec[] = [
  {
    category: '鍵保管庫',
    name: '暗号化鍵保管庫 / パスキーロック',
    library: '@zip.js/zip.js (ZIP一括出力時のみ) / ブラウザ標準 WebAuthn API + Web Crypto API (PBKDF2 / HKDF / AES-GCM)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: '鍵・2FAデータのAES-256-GCM暗号化保管、WebAuthnパスキー/マスターパスワードによる保管庫ロック、.encvault/.zip/.json入出力。',
  },
  {
    category: '暗号化ツール',
    name: 'AES 暗号化 / 復号 (GCM / CBC / CTR / KW)',
    library: 'なし (ブラウザ標準 Web Crypto API)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'Web Cryptography API を使用し、ファイルやテキストをローカルで暗号化・復号。',
  },
  {
    category: '暗号化ツール',
    name: 'RSA 公開鍵暗号化 / 復号 (RSA-OAEP)',
    library: 'なし (ブラウザ標準 Web Crypto API)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'PKCS#8 PEM形式で鍵ペア生成・ハイブリッド暗号化・復号を実行。',
  },
  {
    category: '暗号化ツール',
    name: '電子署名・検証 (Ed25519 / secp256k1 / RSA-PSS / ECDSA)',
    library: '@noble/curves / ブラウザ標準 Web Crypto API',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'ファイルの真正性検証および改ざん検知署名。',
  },
  {
    category: 'ファイル・検証',
    name: 'ハッシュ計算 (SHA-2 / SHA-3 / Keccak / BLAKE3 / BLAKE2b / MD5 / RIPEMD-160)',
    library: '@noble/hashes / ブラウザ標準 Web Crypto API',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: '12種類の暗号学的ハッシュ算出とチェックサム自動照合。',
  },
  {
    category: '暗号化ツール',
    name: 'ChaCha20-Poly1305 / XChaCha20 暗号化・復号',
    library: '@noble/ciphers',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'RFC 8439 準拠の AEAD 暗号ストリーム。',
  },
  {
    category: '暗号化ツール',
    name: 'Salsa20 / XSalsa20-Poly1305 暗号化・復号',
    library: '@noble/ciphers (salsa)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'Salsa20 および 192-bit ノンス対応 XSalsa20-Poly1305 AEAD。',
  },
  {
    category: '暗号化ツール',
    name: 'Blowfish 暗号化・復号 (CBC / ECB)',
    library: 'egoroof-blowfish',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: '64 ビット可変長鍵 (32〜448 ビット) 対称ブロック暗号。',
  },
  {
    category: '特殊暗号',
    name: 'フォーマット維持暗号 (FF1)',
    library: '@noble/ciphers (ff1)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'NIST SP 800-38G 準拠。桁数・書式を維持したまま暗号化・復号。',
  },
  {
    category: 'アーカイブ圧縮',
    name: 'ZIP / tar / Gzip 圧縮・展開',
    library: '@zip.js/zip.js (ZIP) / ブラウザ標準 CompressionStream API (Gzip)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: '非暗号化 ZIP、WinZip AE-2 / ZipCrypto 暗号化 ZIP、tar / tar.gz の生成・展開。',
  },
  {
    category: '暗号化ツール',
    name: 'OpenPGP 暗号化・復号・鍵管理',
    library: 'openpgp',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'PGP Armored 形式の暗号化・署名・鍵生成。',
  },
  {
    category: '耐量子暗号',
    name: '耐量子暗号 (ML-KEM / ML-DSA)',
    library: '@noble/post-quantum',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'NIST FIPS 203 (ML-KEM / Kyber) および FIPS 204 (ML-DSA / Dilithium)。',
  },
  {
    category: '特殊暗号',
    name: 'タイムロック暗号',
    library: 'tlock-js, drand-client, @noble/curves',
    hasNetwork: true,
    networkDetails: '通信あり: drand 分散ビーコン API (https://api.drand.sh/)',
    description: '指定時刻まで復号できない暗号。drand API へ公開ランダムネス取得の GET リクエストのみを行います (暗号文や平文は非送信)。',
  },
  {
    category: '共有・通信',
    name: 'P2P 暗号化通信 (WebRTC / BroadcastChannel)',
    library: 'なし (ブラウザ標準 WebRTC / BroadcastChannel API)',
    hasNetwork: true,
    networkDetails: '通信あり (WebRTC モード時: STUN stun:stun.l.google.com / 同一端末タブ間モードは通信なし)',
    description: '端末間の直接ファイル・メッセージ暗号化送受信。',
  },
  {
    category: '認証・分散',
    name: '2要素認証 (TOTP / HOTP) / QRスキャン / Shamir 秘密分散',
    library: 'jsqr (QR読取) / qrcode (QR出力) / ブラウザ標準 MediaDevices + Web Crypto API',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'ワンタイムパスワード生成、カメラ・画像からのotpauth QRコード解析、保管庫統合保護、および多項式補間秘密分散。',
  },
  {
    category: 'ファイル処理',
    name: 'メタデータ消去 / ファイル完全消去',
    library: 'piexifjs, browser-id3-writer, pdf-lib (メタデータ処理時)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'Exif・ID3・PDFメタデータの編集・消去、および乱数上書きによるファイル完全消去。',
  },
  {
    category: '特殊暗号',
    name: '属性ベース暗号 (ABE) / 完全準同型暗号 (FHE) / リング署名',
    library: '@noble/curves',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'ポリシー制御暗号化、暗号化状態での加算集計、匿名リング署名。',
  },
  {
    category: '鍵管理',
    name: 'Argon2id / scrypt / PBKDF2 鍵導出',
    library: '@noble/hashes (argon2 / scrypt) / ブラウザ標準 Web Crypto API',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'RFC 9106 準拠 Argon2id/i/d、scrypt、PBKDF2 によるパスワード鍵導出および PHC 文字列照合。',
  },
  {
    category: '署名・検証',
    name: 'BLS 署名 (BLS12-381)',
    library: '@noble/curves (bls12-381)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'ペアリング暗号に基づく BLS12-381 署名生成、複数署名の単一署名集約、一括検証。',
  },
  {
    category: '署名・検証',
    name: 'JWS / JWE / JWT',
    library: 'jose (Web Crypto API 準拠)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'JWT / JWS / JWE のデコード解析、Compact 署名・検証および JWE 暗号化・復号。',
  },
  {
    category: '古典暗号',
    name: '古典暗号スタジオ',
    library: 'なし (ピュア TypeScript 実装)',
    hasNetwork: false,
    networkDetails: '通信なし (ブラウザ内ローカル処理)',
    description: 'シーザー暗号（総当たり解読付き）、ヴィジュネル暗号、アフィン暗号、アトバシュ、ROT13/47、レールフェンス、プレイフェア暗号。',
  },
];

export const TechnicalSpecsModal: React.FC<Props> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/10 text-indigo-400 rounded-lg border border-indigo-500/20">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-100 flex items-center gap-2">
                外部ライブラリ &amp; 通信仕様 一覧
              </h3>
              <p className="text-xs text-slate-400">
                本アプリケーションの各機能で使用している外部ライブラリおよびネットワーク通信の仕様明細
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Banner */}
        <div className="p-4 bg-emerald-950/30 border-b border-emerald-900/40 flex items-start gap-3 text-xs text-emerald-200">
          <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-emerald-100">完全ローカル・プライバシー優先設計:</span>
            <p className="text-[11px] text-emerald-300/80 mt-0.5 leading-relaxed">
              原則としてすべての暗号鍵生成、暗号化、復号、署名、ハッシュ計算、ZIP圧縮・解凍はブラウザ内部（端末ローカル）で完結します。
              タイムロック暗号（drand公開ビーコン取得）および WebRTC P2P 通信を除き、外部サーバーへの通信は一切行われません。
            </p>
          </div>
        </div>

        {/* List of Features */}
        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {TECHNICAL_SPECS.map((spec, idx) => (
            <div
              key={idx}
              className="p-3.5 bg-slate-950/60 border border-slate-800/80 rounded-lg space-y-2 hover:border-slate-700/80 transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 text-[10px] rounded font-mono bg-slate-800 text-slate-400 border border-slate-700/60">
                    {spec.category}
                  </span>
                  <h4 className="text-xs font-semibold text-slate-200">{spec.name}</h4>
                </div>
                <div className="flex items-center gap-1.5">
                  {spec.hasNetwork ? (
                    <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-amber-950 text-amber-300 border border-amber-800 flex items-center gap-1">
                      <Globe className="w-3 h-3 text-amber-400" />
                      <span>通信あり</span>
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-950 text-emerald-300 border border-emerald-800 flex items-center gap-1">
                      <WifiOff className="w-3 h-3 text-emerald-400" />
                      <span>通信なし</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1">
                <div className="bg-slate-900/80 p-2 rounded border border-slate-800">
                  <span className="text-slate-400 font-medium block">使用外部ライブラリ:</span>
                  <span className="text-indigo-300 font-mono">{spec.library}</span>
                </div>
                <div className="bg-slate-900/80 p-2 rounded border border-slate-800">
                  <span className="text-slate-400 font-medium block">通信詳細:</span>
                  <span className={spec.hasNetwork ? 'text-amber-300' : 'text-emerald-300'}>
                    {spec.networkDetails}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed pt-0.5">
                {spec.description}
              </p>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/70 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
