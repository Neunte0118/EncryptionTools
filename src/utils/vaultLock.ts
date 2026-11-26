import { KeyVaultFile } from '../types/crypto';
import { base64ToBuffer, bufferToBase64 } from './cryptoUtils';

export const VAULT_LOCK_META_KEY = 'local_crypto_vault_lock_meta_v1';
export const VAULT_LOCKED_PAYLOAD_KEY = 'local_crypto_vault_locked_data_v1';
const PLAINTEXT_VAULT_KEY = 'local_crypto_vault_data';
const LEGACY_2FA_KEY = 'encryption_tools_local_2fa_accounts';
const PBKDF2_ITERATIONS = 310000;

export interface PasskeyEntry {
  id: string; // base64url credential ID
  label: string;
  createdAt: string;
  prfSupported: boolean;
  prfSaltBase64?: string;
  ivBase64?: string;
  wrappedVekBase64?: string;
  transports?: string[];
}

export interface VaultLockMeta {
  version: 1;
  enabled: boolean;
  createdAt: string;
  autoLockMinutes: number;
  passwordWrapper: {
    saltBase64: string;
    ivBase64: string;
    wrappedVekBase64: string;
    iterations: number;
  };
  passkeys: PasskeyEntry[];
}

function uint8ToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const view = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    view[i] = binary.charCodeAt(i);
  }
  return view;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

export function getVaultLockMeta(): VaultLockMeta | null {
  try {
    const raw = localStorage.getItem(VAULT_LOCK_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === 1 && parsed.enabled && parsed.passwordWrapper) {
      return {
        ...parsed,
        passkeys: Array.isArray(parsed.passkeys) ? parsed.passkeys : [],
      } as VaultLockMeta;
    }
  } catch {
    // ignore malformed meta
  }
  return null;
}

export function saveVaultLockMeta(meta: VaultLockMeta): void {
  localStorage.setItem(VAULT_LOCK_META_KEY, JSON.stringify(meta));
}

export function isVaultLockEnabled(): boolean {
  const meta = getVaultLockMeta();
  return !!meta?.enabled;
}

export async function generateVaultEncryptionKey(): Promise<CryptoKey> {
  return window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

async function deriveKeyFromPassword(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey']
  );
}

async function deriveKeyFromPrfSecret(prfOutput: ArrayBuffer, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    prfOutput,
    'HKDF',
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: new TextEncoder().encode('local-crypto-vault-passkey-vek-wrap-v1'),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey']
  );
}

async function wrapVekWithKey(vek: CryptoKey, wrappingKey: CryptoKey): Promise<{
  ivBase64: string;
  wrappedVekBase64: string;
}> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await window.crypto.subtle.wrapKey(
    'raw',
    vek,
    wrappingKey,
    { name: 'AES-GCM', iv: toArrayBuffer(iv) }
  );
  return {
    ivBase64: bufferToBase64(toArrayBuffer(iv)),
    wrappedVekBase64: bufferToBase64(wrapped),
  };
}

async function unwrapVekWithKey(
  wrappedVekBase64: string,
  ivBase64: string,
  unwrappingKey: CryptoKey
): Promise<CryptoKey> {
  const wrappedBuf = base64ToBuffer(wrappedVekBase64);
  const ivBuf = base64ToBuffer(ivBase64);
  return window.crypto.subtle.unwrapKey(
    'raw',
    wrappedBuf,
    unwrappingKey,
    { name: 'AES-GCM', iv: ivBuf },
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function saveEncryptedVaultPayload(
  vault: KeyVaultFile,
  vek: CryptoKey
): Promise<void> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(vault));
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    vek,
    encoded
  );
  const payload = {
    v: 1,
    iv: bufferToBase64(toArrayBuffer(iv)),
    data: bufferToBase64(ciphertext),
  };
  localStorage.setItem(VAULT_LOCKED_PAYLOAD_KEY, JSON.stringify(payload));
  localStorage.removeItem(PLAINTEXT_VAULT_KEY);
  localStorage.removeItem(LEGACY_2FA_KEY);
}

export async function loadEncryptedVaultPayload(vek: CryptoKey): Promise<KeyVaultFile> {
  const raw = localStorage.getItem(VAULT_LOCKED_PAYLOAD_KEY);
  if (!raw) {
    throw new Error('暗号化された保管庫データが見つかりません');
  }
  const parsed = JSON.parse(raw);
  const iv = base64ToBuffer(parsed.iv);
  const data = base64ToBuffer(parsed.data);
  const decrypted = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    vek,
    data
  );
  const jsonStr = new TextDecoder().decode(decrypted);
  const vault = JSON.parse(jsonStr);
  return {
    format: 'local-crypto-vault-v1',
    version: 1,
    vaultName: vault.vaultName || 'ローカル暗号鍵管理ファイル',
    exportedAt: vault.exportedAt || new Date().toISOString(),
    keys: Array.isArray(vault.keys) ? vault.keys : [],
    totpAccounts: Array.isArray(vault.totpAccounts) ? vault.totpAccounts : [],
  };
}

export async function enableVaultLockWithPassword(
  vault: KeyVaultFile,
  masterPassword: string,
  autoLockMinutes = 15
): Promise<{ vek: CryptoKey; meta: VaultLockMeta }> {
  if (masterPassword.length < 8) {
    throw new Error('マスターパスワードは8文字以上で設定してください');
  }

  const vek = await generateVaultEncryptionKey();
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const pwKey = await deriveKeyFromPassword(masterPassword, salt, PBKDF2_ITERATIONS);
  const { ivBase64, wrappedVekBase64 } = await wrapVekWithKey(vek, pwKey);

  const meta: VaultLockMeta = {
    version: 1,
    enabled: true,
    createdAt: new Date().toISOString(),
    autoLockMinutes,
    passwordWrapper: {
      saltBase64: bufferToBase64(toArrayBuffer(salt)),
      ivBase64,
      wrappedVekBase64,
      iterations: PBKDF2_ITERATIONS,
    },
    passkeys: [],
  };

  await saveEncryptedVaultPayload(vault, vek);
  saveVaultLockMeta(meta);
  return { vek, meta };
}

export async function unlockVaultWithPassword(
  masterPassword: string
): Promise<{ vek: CryptoKey; vault: KeyVaultFile }> {
  const meta = getVaultLockMeta();
  if (!meta) {
    throw new Error('保管庫ロックが設定されていません');
  }
  const { saltBase64, ivBase64, wrappedVekBase64, iterations } = meta.passwordWrapper;
  const salt = new Uint8Array(base64ToBuffer(saltBase64));
  const pwKey = await deriveKeyFromPassword(masterPassword, salt, iterations || PBKDF2_ITERATIONS);

  let vek: CryptoKey;
  try {
    vek = await unwrapVekWithKey(wrappedVekBase64, ivBase64, pwKey);
  } catch {
    throw new Error('マスターパスワードが正しくありません');
  }

  const vault = await loadEncryptedVaultPayload(vek);
  return { vek, vault };
}

export async function changeMasterPassword(
  vek: CryptoKey,
  newPassword: string
): Promise<VaultLockMeta> {
  if (newPassword.length < 8) {
    throw new Error('新しいマスターパスワードは8文字以上で設定してください');
  }
  const meta = getVaultLockMeta();
  if (!meta) {
    throw new Error('保管庫ロックが設定されていません');
  }

  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const pwKey = await deriveKeyFromPassword(newPassword, salt, PBKDF2_ITERATIONS);
  const { ivBase64, wrappedVekBase64 } = await wrapVekWithKey(vek, pwKey);

  const updated: VaultLockMeta = {
    ...meta,
    passwordWrapper: {
      saltBase64: bufferToBase64(toArrayBuffer(salt)),
      ivBase64,
      wrappedVekBase64,
      iterations: PBKDF2_ITERATIONS,
    },
  };
  saveVaultLockMeta(updated);
  return updated;
}

export function updateAutoLockMinutes(minutes: number): VaultLockMeta | null {
  const meta = getVaultLockMeta();
  if (!meta) return null;
  const updated: VaultLockMeta = {
    ...meta,
    autoLockMinutes: minutes,
  };
  saveVaultLockMeta(updated);
  return updated;
}

export function disableVaultLock(vault: KeyVaultFile): void {
  localStorage.setItem(PLAINTEXT_VAULT_KEY, JSON.stringify(vault, null, 2));
  localStorage.removeItem(VAULT_LOCK_META_KEY);
  localStorage.removeItem(VAULT_LOCKED_PAYLOAD_KEY);
}

export function wipeLockedVaultData(): void {
  localStorage.removeItem(VAULT_LOCK_META_KEY);
  localStorage.removeItem(VAULT_LOCKED_PAYLOAD_KEY);
  localStorage.removeItem(PLAINTEXT_VAULT_KEY);
  localStorage.removeItem(LEGACY_2FA_KEY);
}

function formatWebAuthnError(err: unknown): Error {
  const e = err as { name?: string; message?: string };
  if (e?.name === 'NotAllowedError') {
    return new Error('パスキー認証がキャンセルされたか、この環境では操作が許可されませんでした');
  }
  if (e?.name === 'SecurityError') {
    return new Error('セキュリティ制限により現在のドメインまたはフレーム内で WebAuthn を実行できません');
  }
  if (e?.name === 'InvalidStateError') {
    return new Error('この認証器はすでに登録されています');
  }
  if (e?.name === 'NotSupportedError') {
    return new Error('お使いのブラウザまたは認証器は必要な認証方式に対応していません');
  }
  return new Error(e?.message || 'WebAuthn 処理に失敗しました');
}

export async function registerPasskeyForVault(
  vek: CryptoKey,
  label: string
): Promise<{ meta: VaultLockMeta; entry: PasskeyEntry; prfSupported: boolean }> {
  if (!isWebAuthnSupported()) {
    throw new Error('お使いのブラウザは WebAuthn / パスキーに対応していません');
  }
  const meta = getVaultLockMeta();
  if (!meta) {
    throw new Error('先にマスターパスワードで保管庫ロックを有効化してください');
  }

  const challenge = window.crypto.getRandomValues(new Uint8Array(32));
  const userId = window.crypto.getRandomValues(new Uint8Array(16));
  const prfSalt = window.crypto.getRandomValues(new Uint8Array(32));

  let credential: PublicKeyCredential | null = null;
  try {
    credential = (await navigator.credentials.create({
      publicKey: {
        challenge: toArrayBuffer(challenge),
        rp: {
          name: 'Local Crypto Vault',
        },
        user: {
          id: toArrayBuffer(userId),
          name: 'vault-owner@local',
          displayName: label.trim() || 'Local Crypto Vault',
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },   // ES256
          { alg: -257, type: 'public-key' }, // RS256
        ],
        authenticatorSelection: {
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        extensions: {
          prf: {
            eval: {
              first: toArrayBuffer(prfSalt),
            },
          },
        } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    throw formatWebAuthnError(err);
  }

  if (!credential) {
    throw new Error('パスキーの作成がキャンセルされました');
  }

  const credId = uint8ToBase64Url(new Uint8Array(credential.rawId));
  const response = credential.response as AuthenticatorAttestationResponse;
  const transports = typeof response.getTransports === 'function' ? response.getTransports() : undefined;

  const extResults = (credential.getClientExtensionResults?.() || {}) as {
    prf?: {
      enabled?: boolean;
      results?: {
        first?: ArrayBuffer;
      };
    };
  };

  let prfOutput: ArrayBuffer | undefined = extResults.prf?.results?.first;

  // If PRF is enabled on authenticator but output wasn't included in create(), request it via get()
  if (!prfOutput && extResults.prf?.enabled) {
    try {
      const getChallenge = window.crypto.getRandomValues(new Uint8Array(32));
      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge: toArrayBuffer(getChallenge),
          allowCredentials: [
            {
              id: toArrayBuffer(new Uint8Array(credential.rawId)),
              type: 'public-key',
              transports: transports as AuthenticatorTransport[] | undefined,
            },
          ],
          userVerification: 'required',
          timeout: 60000,
          extensions: {
            prf: {
              eval: {
                first: toArrayBuffer(prfSalt),
              },
            },
          } as AuthenticationExtensionsClientInputs,
        },
      })) as PublicKeyCredential | null;

      const getExt = (assertion?.getClientExtensionResults?.() || {}) as {
        prf?: { results?: { first?: ArrayBuffer } };
      };
      prfOutput = getExt.prf?.results?.first;
    } catch {
      // Fallback gracefully if follow-up assertion declined or failed
      prfOutput = undefined;
    }
  }

  let entry: PasskeyEntry;
  const prfSupported = !!prfOutput;

  if (prfOutput) {
    const prfKey = await deriveKeyFromPrfSecret(prfOutput, prfSalt);
    const { ivBase64, wrappedVekBase64 } = await wrapVekWithKey(vek, prfKey);
    entry = {
      id: credId,
      label: label.trim() || 'パスキー',
      createdAt: new Date().toISOString(),
      prfSupported: true,
      prfSaltBase64: bufferToBase64(toArrayBuffer(prfSalt)),
      ivBase64,
      wrappedVekBase64,
      transports,
    };
  } else {
    entry = {
      id: credId,
      label: label.trim() || 'パスキー',
      createdAt: new Date().toISOString(),
      prfSupported: false,
      transports,
    };
  }

  const updatedMeta: VaultLockMeta = {
    ...meta,
    passkeys: [entry, ...meta.passkeys.filter((p) => p.id !== entry.id)],
  };
  saveVaultLockMeta(updatedMeta);

  return { meta: updatedMeta, entry, prfSupported };
}

export async function unlockVaultWithPasskey(): Promise<{
  vek: CryptoKey;
  vault: KeyVaultFile;
  credentialId: string;
}> {
  if (!isWebAuthnSupported()) {
    throw new Error('お使いのブラウザは WebAuthn / パスキーに対応していません');
  }
  const meta = getVaultLockMeta();
  if (!meta) {
    throw new Error('保管庫ロックが設定されていません');
  }

  const prfPasskeys = meta.passkeys.filter(
    (p) => p.prfSupported && p.prfSaltBase64 && p.ivBase64 && p.wrappedVekBase64
  );
  if (prfPasskeys.length === 0) {
    throw new Error('復号鍵導出対応のパスキーが登録されていません。マスターパスワードで解除してください。');
  }

  const challenge = window.crypto.getRandomValues(new Uint8Array(32));
  const prfExtension =
    prfPasskeys.length === 1
      ? { eval: { first: base64ToBuffer(prfPasskeys[0].prfSaltBase64!) } }
      : {
          evalByCredential: Object.fromEntries(
            prfPasskeys.map((pk) => [pk.id, { first: base64ToBuffer(pk.prfSaltBase64!) }])
          ),
        };

  let assertion: PublicKeyCredential | null = null;
  try {
    assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: toArrayBuffer(challenge),
        allowCredentials: prfPasskeys.map((pk) => ({
          id: base64UrlToUint8(pk.id),
          type: 'public-key' as const,
          transports: pk.transports as AuthenticatorTransport[] | undefined,
        })),
        userVerification: 'required',
        timeout: 60000,
        extensions: {
          prf: prfExtension,
        } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    throw formatWebAuthnError(err);
  }

  if (!assertion) {
    throw new Error('パスキー認証がキャンセルされました');
  }

  const credId = uint8ToBase64Url(new Uint8Array(assertion.rawId));
  const matched = prfPasskeys.find((p) => p.id === credId) || prfPasskeys[0];
  const extResults = (assertion.getClientExtensionResults?.() || {}) as {
    prf?: { results?: { first?: ArrayBuffer } };
  };

  const prfOutput = extResults.prf?.results?.first;
  if (!prfOutput) {
    throw new Error('認証器から PRF 鍵出力を取得できませんでした。マスターパスワードで解除してください。');
  }

  const prfSalt = new Uint8Array(base64ToBuffer(matched.prfSaltBase64!));
  const prfKey = await deriveKeyFromPrfSecret(prfOutput, prfSalt);

  let vek: CryptoKey;
  try {
    vek = await unwrapVekWithKey(matched.wrappedVekBase64!, matched.ivBase64!, prfKey);
  } catch {
    throw new Error('パスキーによる保管庫鍵の復号に失敗しました。マスターパスワードで解除してください。');
  }

  const vault = await loadEncryptedVaultPayload(vek);
  return { vek, vault, credentialId: matched.id };
}

export function removePasskeyFromVault(credentialId: string): VaultLockMeta | null {
  const meta = getVaultLockMeta();
  if (!meta) return null;
  const updated: VaultLockMeta = {
    ...meta,
    passkeys: meta.passkeys.filter((p) => p.id !== credentialId),
  };
  saveVaultLockMeta(updated);
  return updated;
}
