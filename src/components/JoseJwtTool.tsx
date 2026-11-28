import React, { useState, useMemo } from 'react';
import {
  CompactSign,
  compactVerify,
  CompactEncrypt,
  compactDecrypt,
  decodeProtectedHeader,
  generateKeyPair,
  exportSPKI,
  exportPKCS8,
  importSPKI,
  importPKCS8,
  importJWK,
  exportJWK,
  base64url,
} from 'jose';
import { KeyVaultFile } from '../types/crypto';
import {
  ShieldCheck,
  AlertTriangle,
  Copy,
  Check,
  Dices,
  FileCode2,
  Lock,
  Unlock,
  Search,
  Upload,
  Download,
  FileText,
  File as FileIcon,
} from 'lucide-react';
import { FeatureLibraryBadge } from './FeatureLibraryBadge';
import { FileLoaderButton } from './FileLoaderButton';

interface Props {
  vault?: KeyVaultFile;
}

type JwsAlg = 'HS256' | 'HS384' | 'HS512' | 'RS256' | 'PS256' | 'ES256' | 'ES384' | 'EdDSA';
type JweAlg = 'RSA-OAEP-256' | 'ECDH-ES+A256KW' | 'A256GCMKW' | 'dir';
type JweEnc = 'A256GCM' | 'A128GCM';

function formatUnixTime(sec: unknown): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return null;
  return new Date(sec * 1000).toLocaleString('ja-JP');
}

async function parseKeyMaterial(
  raw: string,
  alg: string,
  kind: 'sign' | 'verify' | 'encrypt' | 'decrypt'
) {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('鍵データを入力してください');

  if (alg.startsWith('HS')) {
    return new TextEncoder().encode(trimmed);
  }

  if (trimmed.startsWith('{')) {
    const jwk = JSON.parse(trimmed);
    return await importJWK(jwk, alg);
  }

  if (trimmed.includes('BEGIN PRIVATE KEY') || trimmed.includes('BEGIN RSA PRIVATE KEY') || trimmed.includes('BEGIN EC PRIVATE KEY')) {
    return await importPKCS8(trimmed, alg);
  }

  if (trimmed.includes('BEGIN PUBLIC KEY')) {
    return await importSPKI(trimmed, alg);
  }

  if (kind === 'encrypt' || kind === 'decrypt') {
    if (alg === 'A256GCMKW' || alg === 'dir') {
      // Allow raw 32-byte hex or base64url
      const cleanHex = trimmed.replace(/\s+/g, '');
      if (/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
        const bytes = new Uint8Array(32);
        for (let i = 0; i < 64; i += 2) {
          bytes[i / 2] = parseInt(cleanHex.slice(i, i + 2), 16);
        }
        return bytes;
      }
      const decoded = base64url.decode(trimmed);
      if (decoded.length === 32) return decoded;
      throw new Error(`${alg} には 32バイトの鍵 (Hex 64文字 / Base64url / JWK) を指定してください`);
    }
  }

  throw new Error('鍵形式を認識できませんでした (PEM / JWK JSON / HMACシークレットに対応)');
}

export const JoseJwtTool: React.FC<Props> = ({ vault }) => {
  const [activeTab, setActiveTab] = useState<'inspect' | 'sign' | 'verify' | 'jwe'>('inspect');

  // Inspect state
  const [inspectToken, setInspectToken] = useState('');

  // JWS Sign state
  const [jwsAlg, setJwsAlg] = useState<JwsAlg>('ES256');
  const [jwsSignKey, setJwsSignKey] = useState('');
  const [jwsVerifyKey, setJwsVerifyKey] = useState('');
  const [jwsTargetType, setJwsTargetType] = useState<'text' | 'file'>('text');
  const [jwsFile, setJwsFile] = useState<{ name: string; size: number; bytes: Uint8Array } | null>(null);
  const [jwsPayload, setJwsPayload] = useState(
    JSON.stringify({ sub: 'user-1024', scope: 'vault:read', iat: Math.floor(Date.now() / 1000) }, null, 2)
  );
  const [expMinutes, setExpMinutes] = useState<number>(60);
  const [generatedJws, setGeneratedJws] = useState('');

  // JWS Verify state
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [verifyKeyInput, setVerifyKeyInput] = useState('');
  const [verifyStatus, setVerifyStatus] = useState<{
    checked: boolean;
    valid?: boolean;
    msg?: string;
    payload?: string;
    payloadBytes?: Uint8Array;
    header?: string;
  }>({ checked: false });

  // JWE state
  const [jweAlg, setJweAlg] = useState<JweAlg>('RSA-OAEP-256');
  const [jweEnc, setJweEnc] = useState<JweEnc>('A256GCM');
  const [jweTargetType, setJweTargetType] = useState<'text' | 'file'>('text');
  const [jweFile, setJweFile] = useState<{ name: string; size: number; bytes: Uint8Array } | null>(null);
  const [jweEncryptKey, setJweEncryptKey] = useState('');
  const [jweDecryptKey, setJweDecryptKey] = useState('');
  const [jwePlaintext, setJwePlaintext] = useState('{"secret":"confidential-token-payload"}');
  const [jweToken, setJweToken] = useState('');
  const [jweDecryptedOut, setJweDecryptedOut] = useState('');
  const [jweDecryptedBytes, setJweDecryptedBytes] = useState<Uint8Array | null>(null);

  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const inspected = useMemo(() => {
    const raw = inspectToken.trim();
    if (!raw) return null;
    const parts = raw.split('.');
    if (parts.length !== 3 && parts.length !== 5) {
      return { error: `トークンのセグメント数が不正です (${parts.length} 個。JWSは3個、JWEは5個)` };
    }

    try {
      const header = decodeProtectedHeader(raw);
      if (parts.length === 3) {
        const payloadBytes = base64url.decode(parts[1]);
        const payloadText = new TextDecoder().decode(payloadBytes);
        let parsedJson: Record<string, unknown> | null = null;
        try {
          const obj = JSON.parse(payloadText);
          if (obj && typeof obj === 'object') parsedJson = obj;
        } catch {
          // non-JSON raw payload
        }
        const sigBytes = base64url.decode(parts[2]);
        return {
          kind: 'JWS / JWT' as const,
          headerJson: JSON.stringify(header, null, 2),
          payloadText: parsedJson ? JSON.stringify(parsedJson, null, 2) : payloadText,
          sigLength: sigBytes.length,
          iatText: parsedJson ? formatUnixTime(parsedJson.iat) : null,
          expText: parsedJson ? formatUnixTime(parsedJson.exp) : null,
          isExpired:
            parsedJson && typeof parsedJson.exp === 'number'
              ? parsedJson.exp * 1000 < Date.now()
              : false,
        };
      }

      return {
        kind: 'JWE' as const,
        headerJson: JSON.stringify(header, null, 2),
        encKeyBytes: base64url.decode(parts[1]).length,
        ivBytes: base64url.decode(parts[2]).length,
        ciphertextBytes: base64url.decode(parts[3]).length,
        tagBytes: base64url.decode(parts[4]).length,
      };
    } catch (err: any) {
      return { error: err?.message || 'デコードに失敗しました' };
    }
  }, [inspectToken]);

  const handleGenerateJwsKey = async () => {
    setError('');
    try {
      if (jwsAlg.startsWith('HS')) {
        const bytes = window.crypto.getRandomValues(new Uint8Array(32));
        const b64 = base64url.encode(bytes);
        setJwsSignKey(b64);
        setJwsVerifyKey(b64);
        setVerifyKeyInput(b64);
        return;
      }
      const { publicKey, privateKey } = await generateKeyPair(jwsAlg, { extractable: true });
      const privPem = await exportPKCS8(privateKey);
      const pubPem = await exportSPKI(publicKey);
      setJwsSignKey(privPem);
      setJwsVerifyKey(pubPem);
      setVerifyKeyInput(pubPem);
    } catch (err: any) {
      setError(err?.message || 'JWS 鍵の生成に失敗しました');
    }
  };

  const handleSignJws = async () => {
    setError('');
    try {
      const key = await parseKeyMaterial(jwsSignKey, jwsAlg, 'sign');
      let payloadBytes: Uint8Array;
      let typ: string | undefined;

      if (jwsTargetType === 'file') {
        if (!jwsFile) throw new Error('署名するファイルを選択してください');
        payloadBytes = jwsFile.bytes;
      } else {
        try {
          const obj = JSON.parse(jwsPayload);
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            typ = 'JWT';
            const enriched = { ...obj };
            if (expMinutes > 0 && enriched.exp === undefined) {
              enriched.exp = Math.floor(Date.now() / 1000) + expMinutes * 60;
            }
            payloadBytes = new TextEncoder().encode(JSON.stringify(enriched));
          } else {
            payloadBytes = new TextEncoder().encode(jwsPayload);
          }
        } catch {
          payloadBytes = new TextEncoder().encode(jwsPayload);
        }
      }

      const token = await new CompactSign(payloadBytes)
        .setProtectedHeader(typ ? { alg: jwsAlg, typ } : { alg: jwsAlg })
        .sign(key);

      setGeneratedJws(token);
      setInspectToken(token);
      setVerifyTokenInput(token);
      if (jwsVerifyKey) setVerifyKeyInput(jwsVerifyKey);
    } catch (err: any) {
      setError(err?.message || 'JWS 署名生成に失敗しました');
    }
  };

  const handleVerifyJws = async () => {
    setError('');
    setVerifyStatus({ checked: false });
    const raw = verifyTokenInput.trim();
    if (!raw) return;

    try {
      const header = decodeProtectedHeader(raw);
      const alg = header.alg || jwsAlg;
      const key = await parseKeyMaterial(verifyKeyInput, alg, 'verify');
      const { payload, protectedHeader } = await compactVerify(raw, key);
      let formattedPayload = '';
      let claimMsg = '';
      try {
        const decodedPayload = new TextDecoder('utf-8', { fatal: true }).decode(payload);
        formattedPayload = decodedPayload;
        try {
          const obj = JSON.parse(decodedPayload);
          formattedPayload = JSON.stringify(obj, null, 2);
          if (typeof obj.exp === 'number' && obj.exp * 1000 < Date.now()) {
            claimMsg = ' (注意: 署名は有効ですが exp 有効期限が切れています)';
          }
        } catch {
          // plain UTF-8
        }
      } catch {
        formattedPayload = `[バイナリデータ: ${payload.length.toLocaleString()} bytes]`;
      }

      setVerifyStatus({
        checked: true,
        valid: true,
        msg: `署名検証成功 (${protectedHeader.alg})${claimMsg}`,
        payload: formattedPayload,
        payloadBytes: payload,
        header: JSON.stringify(protectedHeader, null, 2),
      });
    } catch (err: any) {
      setVerifyStatus({
        checked: true,
        valid: false,
        msg: `検証失敗: ${err?.message || '署名が一致しません'}`,
      });
    }
  };

  const handleGenerateJweKey = async () => {
    setError('');
    try {
      if (jweAlg === 'dir' || jweAlg === 'A256GCMKW') {
        const bytes = window.crypto.getRandomValues(new Uint8Array(32));
        const b64 = base64url.encode(bytes);
        setJweEncryptKey(b64);
        setJweDecryptKey(b64);
        return;
      }
      const { publicKey, privateKey } = await generateKeyPair(jweAlg, { extractable: true });
      const pubJwk = await exportJWK(publicKey);
      const privJwk = await exportJWK(privateKey);
      setJweEncryptKey(JSON.stringify(pubJwk, null, 2));
      setJweDecryptKey(JSON.stringify(privJwk, null, 2));
    } catch (err: any) {
      setError(err?.message || 'JWE 鍵の生成に失敗しました');
    }
  };

  const handleEncryptJwe = async () => {
    setError('');
    try {
      const key = await parseKeyMaterial(jweEncryptKey, jweAlg, 'encrypt');
      const plainBytes =
        jweTargetType === 'file'
          ? (() => {
              if (!jweFile) throw new Error('暗号化するファイルを選択してください');
              return jweFile.bytes;
            })()
          : new TextEncoder().encode(jwePlaintext);
      const token = await new CompactEncrypt(plainBytes)
        .setProtectedHeader({ alg: jweAlg, enc: jweEnc })
        .encrypt(key);
      setJweToken(token);
      setInspectToken(token);
    } catch (err: any) {
      setError(err?.message || 'JWE 暗号化に失敗しました');
    }
  };

  const handleDecryptJwe = async () => {
    setError('');
    setJweDecryptedOut('');
    setJweDecryptedBytes(null);
    try {
      const header = decodeProtectedHeader(jweToken.trim());
      const alg = header.alg || jweAlg;
      const key = await parseKeyMaterial(jweDecryptKey, alg, 'decrypt');
      const { plaintext } = await compactDecrypt(jweToken.trim(), key);
      setJweDecryptedBytes(plaintext);
      try {
        setJweDecryptedOut(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
      } catch {
        setJweDecryptedOut(`[バイナリデータ: ${plaintext.length.toLocaleString()} bytes]`);
      }
    } catch (err: any) {
      setError(err?.message || 'JWE 復号に失敗しました');
    }
  };

  const handleDownloadBytes = (data: Uint8Array | string, filename: string) => {
    const content = typeof data === 'string' ? data : (() => {
      const copy = new Uint8Array(data.length);
      copy.set(data);
      return copy;
    })();
    const blob = new Blob([content], {
      type: typeof data === 'string' ? 'text/plain;charset=utf-8' : 'application/octet-stream',
    });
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

  const vaultSigningKeys =
    vault?.keys.filter(
      (k) => k.type === 'rsa-pss' || k.type === 'ecdsa' || k.type === 'ed25519' || k.type === 'hmac'
    ) || [];

  return (
    <div className="space-y-6">
      <FeatureLibraryBadge
        library="jose (Web Crypto API 準拠)"
        hasNetwork={false}
        networkDetails="通信なし (ブラウザ内ローカル処理)"
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <FileCode2 className="w-5 h-5 text-indigo-400" />
          <h2 className="text-base font-bold text-slate-100">JWS / JWE / JWT</h2>
        </div>

        <div className="flex flex-wrap rounded-lg bg-slate-900 p-0.5 border border-slate-800 text-xs">
          {(
            [
              { id: 'inspect', label: 'デコード解析' },
              { id: 'sign', label: 'JWS / JWT 署名' },
              { id: 'verify', label: 'JWS 検証' },
              { id: 'jwe', label: 'JWE 暗号化・復号' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setError('');
              }}
              className={`px-3 py-1 rounded transition-colors ${
                activeTab === tab.id ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-950/70 border border-rose-800 rounded-lg text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tab 1: Inspect */}
      {activeTab === 'inspect' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-slate-200">
              <Search className="w-4 h-4 text-indigo-400" />
              <span>JWT / JWS / JWE コンパクトシリアライゼーション解析</span>
            </div>
            <FileLoaderButton
              mode="text"
              label="ファイル読込"
              onFileLoaded={(content) => setInspectToken(content.trim())}
            />
          </div>

          <textarea
            rows={4}
            value={inspectToken}
            onChange={(e) => setInspectToken(e.target.value)}
            placeholder="eyJhbGciOi... (JWS / JWT または JWE 文字列を貼り付け)"
            className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-slate-100 focus:outline-none focus:border-indigo-500 break-all"
          />

          {inspected && 'error' in inspected && (
            <div className="p-3 bg-rose-950/60 border border-rose-800 rounded-lg text-rose-200">
              {inspected.error}
            </div>
          )}

          {inspected && !('error' in inspected) && (
            <div className="space-y-4 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 rounded bg-indigo-950 text-indigo-300 border border-indigo-800 font-mono font-semibold">
                  形式: {inspected.kind}
                </span>
                {inspected.kind === 'JWS / JWT' && (
                  <span className="px-2.5 py-1 rounded bg-slate-800 text-slate-300 font-mono">
                    署名長: {inspected.sigLength} bytes
                  </span>
                )}
                {inspected.kind === 'JWS / JWT' && inspected.expText && (
                  <span
                    className={`px-2.5 py-1 rounded border font-mono ${
                      inspected.isExpired
                        ? 'bg-rose-950 text-rose-300 border-rose-800'
                        : 'bg-emerald-950 text-emerald-300 border-emerald-800'
                    }`}
                  >
                    {inspected.isExpired ? '期限切れ' : '有効期限内'}: {inspected.expText}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <div className="text-slate-400 font-medium">Protected Header</div>
                  <pre className="p-3 bg-slate-950 border border-slate-800 rounded-lg font-mono text-indigo-300 overflow-x-auto">
                    {inspected.headerJson}
                  </pre>
                </div>

                {inspected.kind === 'JWS / JWT' ? (
                  <div className="space-y-1">
                    <div className="text-slate-400 font-medium">Payload</div>
                    <pre className="p-3 bg-slate-950 border border-slate-800 rounded-lg font-mono text-emerald-300 overflow-x-auto">
                      {inspected.payloadText}
                    </pre>
                    {inspected.iatText && (
                      <div className="text-[11px] text-slate-400 font-mono">
                        発行日時 iat: {inspected.iatText}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2 bg-slate-950 border border-slate-800 rounded-lg p-3">
                    <div className="text-slate-400 font-medium">JWE セグメントサイズ</div>
                    <div className="grid grid-cols-2 gap-2 font-mono text-slate-300">
                      <div>Encrypted Key: {inspected.encKeyBytes} B</div>
                      <div>IV: {inspected.ivBytes} B</div>
                      <div>Ciphertext: {inspected.ciphertextBytes} B</div>
                      <div>Auth Tag: {inspected.tagBytes} B</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: JWS / JWT Sign */}
      {activeTab === 'sign' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-slate-400">署名アルゴリズム:</label>
              <select
                value={jwsAlg}
                onChange={(e) => setJwsAlg(e.target.value as JwsAlg)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 font-mono text-slate-100"
              >
                <option value="ES256">ES256 (ECDSA P-256)</option>
                <option value="ES384">ES384 (ECDSA P-384)</option>
                <option value="EdDSA">EdDSA (Ed25519)</option>
                <option value="PS256">PS256 (RSA-PSS)</option>
                <option value="RS256">RS256 (RSASSA-PKCS1-v1_5)</option>
                <option value="HS256">HS256 (HMAC-SHA256)</option>
                <option value="HS384">HS384 (HMAC-SHA384)</option>
                <option value="HS512">HS512 (HMAC-SHA512)</option>
              </select>

              <select
                value={expMinutes}
                onChange={(e) => setExpMinutes(Number(e.target.value))}
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-slate-200"
              >
                <option value={0}>有効期限なし</option>
                <option value={15}>exp: 15分後</option>
                <option value={60}>exp: 1時間後</option>
                <option value={1440}>exp: 24時間後</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleGenerateJwsKey}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
            >
              <Dices className="w-3.5 h-3.5" />
              <span>鍵ペア / 共通鍵を生成</span>
            </button>
          </div>

          {vaultSigningKeys.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 bg-slate-950/60 border border-slate-800 rounded-lg p-2.5">
              <span className="text-slate-400">保管庫から秘密鍵を読込:</span>
              {vaultSigningKeys.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => {
                    if (k.privateKeyPem) setJwsSignKey(k.privateKeyPem);
                    else if (k.rawKeyBase64) setJwsSignKey(k.rawKeyBase64);
                    if (k.publicKeyPem) setJwsVerifyKey(k.publicKeyPem);
                  }}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700"
                >
                  {k.title} ({k.type})
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-slate-400">署名鍵 (PKCS#8 PEM / JWK / HMAC)</label>
                <FileLoaderButton
                  mode="text"
                  label="鍵ファイル読込"
                  onFileLoaded={(content) => setJwsSignKey(content.trim())}
                />
              </div>
              <textarea
                rows={6}
                value={jwsSignKey}
                onChange={(e) => setJwsSignKey(e.target.value)}
                placeholder="-----BEGIN PRIVATE KEY----- または JWK / 共通鍵"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-amber-300 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-slate-400">ペイロード</label>
                <div className="flex rounded bg-slate-950 p-0.5 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setJwsTargetType('text')}
                    className={`px-2 py-0.5 rounded flex items-center gap-1 ${
                      jwsTargetType === 'text' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400'
                    }`}
                  >
                    <FileText className="w-3 h-3" />
                    <span>JSON / テキスト</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setJwsTargetType('file')}
                    className={`px-2 py-0.5 rounded flex items-center gap-1 ${
                      jwsTargetType === 'file' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400'
                    }`}
                  >
                    <FileIcon className="w-3 h-3" />
                    <span>ファイル</span>
                  </button>
                </div>
              </div>
              {jwsTargetType === 'text' ? (
                <textarea
                  rows={6}
                  value={jwsPayload}
                  onChange={(e) => setJwsPayload(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              ) : (
                <label className="flex flex-col items-center justify-center h-[138px] border-2 border-dashed border-slate-800 hover:border-indigo-500/60 bg-slate-950 rounded-lg cursor-pointer p-4">
                  <input
                    type="file"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const buf = await f.arrayBuffer();
                      setJwsFile({ name: f.name, size: f.size, bytes: new Uint8Array(buf) });
                    }}
                  />
                  <Upload className="w-5 h-5 text-slate-400 mb-1.5" />
                  {jwsFile ? (
                    <div className="text-center">
                      <div className="font-semibold text-indigo-300">{jwsFile.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{jwsFile.size.toLocaleString()} bytes</div>
                    </div>
                  ) : (
                    <span className="text-slate-400">任意のファイルを JWS ペイロードとして選択</span>
                  )}
                </label>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignJws}
            className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
          >
            JWS / JWT に署名
          </button>

          {generatedJws && (
            <div className="space-y-1.5 pt-2">
              <div className="flex items-center justify-between text-slate-400">
                <span>生成された JWS / JWT Compact トークン</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadBytes(generatedJws, `${jwsTargetType === 'file' && jwsFile ? jwsFile.name : 'token'}.jws`)}
                    className="flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    <Download className="w-3 h-3" />
                    <span>保存</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(generatedJws, 'jwsOut')}
                    className="flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    {copiedId === 'jwsOut' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>コピー</span>
                  </button>
                </div>
              </div>
              <textarea
                rows={3}
                readOnly
                value={generatedJws}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-emerald-300 select-all"
              />
            </div>
          )}
        </div>
      )}

      {/* Tab 3: JWS Verify */}
      {activeTab === 'verify' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-slate-400">検証する JWS / JWT トークン</label>
              <FileLoaderButton
                mode="text"
                label="ファイル読込"
                onFileLoaded={(content) => setVerifyTokenInput(content.trim())}
              />
            </div>
            <textarea
              rows={3}
              value={verifyTokenInput}
              onChange={(e) => setVerifyTokenInput(e.target.value)}
              placeholder="eyJhbGciOi..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-slate-400">検証鍵 (SPKI 公開鍵 PEM / JWK / HMAC)</label>
              <FileLoaderButton
                mode="text"
                label="鍵ファイル読込"
                onFileLoaded={(content) => setVerifyKeyInput(content.trim())}
              />
            </div>
            <textarea
              rows={4}
              value={verifyKeyInput}
              onChange={(e) => setVerifyKeyInput(e.target.value)}
              placeholder="-----BEGIN PUBLIC KEY----- または JWK / 共通鍵"
              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-indigo-300 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <button
            type="button"
            onClick={handleVerifyJws}
            disabled={!verifyTokenInput.trim() || !verifyKeyInput.trim()}
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold"
          >
            署名を検証する
          </button>

          {verifyStatus.checked && (
            <div
              className={`p-4 rounded-lg border space-y-3 ${
                verifyStatus.valid
                  ? 'bg-emerald-950/50 border-emerald-800 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-800 text-rose-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  {verifyStatus.valid ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                  <span>{verifyStatus.msg}</span>
                </div>
                {verifyStatus.payloadBytes && (
                  <button
                    type="button"
                    onClick={() => handleDownloadBytes(verifyStatus.payloadBytes!, 'verified_payload.bin')}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ペイロード保存</span>
                  </button>
                )}
              </div>
              {verifyStatus.payload && (
                <pre className="p-3 bg-slate-950 border border-slate-800 rounded font-mono text-emerald-300 overflow-x-auto">
                  {verifyStatus.payload}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: JWE Encrypt & Decrypt */}
      {activeTab === 'jwe' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-slate-400">鍵管理 (alg):</label>
              <select
                value={jweAlg}
                onChange={(e) => setJweAlg(e.target.value as JweAlg)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 font-mono text-slate-100"
              >
                <option value="RSA-OAEP-256">RSA-OAEP-256</option>
                <option value="ECDH-ES+A256KW">ECDH-ES+A256KW</option>
                <option value="A256GCMKW">A256GCMKW</option>
                <option value="dir">dir (直接暗号化)</option>
              </select>

              <label className="text-slate-400 ml-1">暗号化 (enc):</label>
              <select
                value={jweEnc}
                onChange={(e) => setJweEnc(e.target.value as JweEnc)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 font-mono text-slate-100"
              >
                <option value="A256GCM">A256GCM</option>
                <option value="A128GCM">A128GCM</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleGenerateJweKey}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
            >
              <Dices className="w-3.5 h-3.5" />
              <span>JWE 鍵を生成</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Encrypt Side */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-indigo-400" />
                  JWE 暗号化
                </div>
                <FileLoaderButton
                  mode="text"
                  label="公開鍵読込"
                  onFileLoaded={(content) => setJweEncryptKey(content.trim())}
                />
              </div>
              <textarea
                rows={4}
                value={jweEncryptKey}
                onChange={(e) => setJweEncryptKey(e.target.value)}
                placeholder="公開鍵 JWK / PEM または 32バイト共通鍵 Base64url"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 font-mono text-indigo-300"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">暗号化対象</span>
                <div className="flex rounded bg-slate-950 p-0.5 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setJweTargetType('text')}
                    className={`px-2 py-0.5 rounded flex items-center gap-1 ${
                      jweTargetType === 'text' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400'
                    }`}
                  >
                    <FileText className="w-3 h-3" />
                    <span>テキスト</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setJweTargetType('file')}
                    className={`px-2 py-0.5 rounded flex items-center gap-1 ${
                      jweTargetType === 'file' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400'
                    }`}
                  >
                    <FileIcon className="w-3 h-3" />
                    <span>ファイル</span>
                  </button>
                </div>
              </div>
              {jweTargetType === 'text' ? (
                <textarea
                  rows={3}
                  value={jwePlaintext}
                  onChange={(e) => setJwePlaintext(e.target.value)}
                  placeholder="暗号化する平文"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 font-mono text-slate-100"
                />
              ) : (
                <label className="flex flex-col items-center justify-center p-4 border border-dashed border-slate-700 hover:border-indigo-500/60 bg-slate-950 rounded-lg cursor-pointer">
                  <input
                    type="file"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const buf = await f.arrayBuffer();
                      setJweFile({ name: f.name, size: f.size, bytes: new Uint8Array(buf) });
                    }}
                  />
                  <Upload className="w-4 h-4 text-slate-400 mb-1" />
                  {jweFile ? (
                    <span className="font-mono text-indigo-300 text-center">
                      {jweFile.name} ({jweFile.size.toLocaleString()} B)
                    </span>
                  ) : (
                    <span className="text-slate-400">暗号化するファイルを選択</span>
                  )}
                </label>
              )}
              <button
                type="button"
                onClick={handleEncryptJwe}
                disabled={!jweEncryptKey.trim()}
                className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold"
              >
                JWE を生成
              </button>
            </div>

            {/* Decrypt Side */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Unlock className="w-4 h-4 text-emerald-400" />
                  JWE 復号
                </div>
                <FileLoaderButton
                  mode="text"
                  label="秘密鍵読込"
                  onFileLoaded={(content) => setJweDecryptKey(content.trim())}
                />
              </div>
              <textarea
                rows={4}
                value={jweDecryptKey}
                onChange={(e) => setJweDecryptKey(e.target.value)}
                placeholder="秘密鍵 JWK / PEM または 32バイト共通鍵 Base64url"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 font-mono text-amber-300"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">JWE トークン</span>
                <div className="flex items-center gap-2">
                  <FileLoaderButton
                    mode="text"
                    label="JWE読込"
                    onFileLoaded={(content) => setJweToken(content.trim())}
                  />
                  {jweToken && (
                    <button
                      type="button"
                      onClick={() => handleDownloadBytes(jweToken, `${jweTargetType === 'file' && jweFile ? jweFile.name : 'encrypted'}.jwe`)}
                      className="flex items-center gap-1 text-slate-300 hover:text-white"
                    >
                      <Download className="w-3 h-3" />
                      <span>JWE保存</span>
                    </button>
                  )}
                </div>
              </div>
              <textarea
                rows={3}
                value={jweToken}
                onChange={(e) => setJweToken(e.target.value)}
                placeholder="復号する JWE Compact 文字列"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 font-mono text-slate-200"
              />
              <button
                type="button"
                onClick={handleDecryptJwe}
                disabled={!jweDecryptKey.trim() || !jweToken.trim()}
                className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold"
              >
                JWE を復号
              </button>
            </div>
          </div>

          {jweDecryptedOut && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-emerald-400 font-medium">復号されたデータ</div>
                {jweDecryptedBytes && (
                  <button
                    type="button"
                    onClick={() => handleDownloadBytes(jweDecryptedBytes, 'jwe_decrypted.bin')}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>復号ファイル保存</span>
                  </button>
                )}
              </div>
              <pre className="p-3 bg-slate-950 border border-emerald-800/70 rounded-lg font-mono text-emerald-200 overflow-x-auto">
                {jweDecryptedOut}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
