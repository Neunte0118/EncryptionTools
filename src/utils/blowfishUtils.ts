/**
 * Blowfish Block Cipher Utilities
 *
 * Implements Bruce Schneier's 64-bit block cipher with variable key length (32 to 448 bits).
 * Uses `egoroof-blowfish`.
 */

import { Blowfish } from 'egoroof-blowfish';
import { bufferToBase64, base64ToBuffer } from './cryptoUtils';

export type BlowfishMode = 'cbc' | 'ecb';

export interface BlowfishPackage {
  format: 'blowfish-package-v1';
  mode: BlowfishMode;
  keyBits?: number;
  saltB64?: string;
  ivB64?: string;
  ciphertextB64: string;
}

/**
 * Derive variable-length key from password using PBKDF2-SHA256
 */
export async function deriveBlowfishKey(
  password: string,
  salt: Uint8Array,
  keyBits = 256,
  iterations = 100000
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as any,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    keyBits
  );

  return new Uint8Array(derivedBits);
}

/**
 * Encrypt bytes using Blowfish (CBC or ECB, PKCS#5)
 */
export function encryptBlowfishBytes(
  data: Uint8Array,
  key: Uint8Array,
  mode: BlowfishMode = 'cbc',
  customIv?: Uint8Array
): { ciphertext: Uint8Array; iv?: Uint8Array } {
  if (key.length < 4 || key.length > 56) {
    throw new Error('Blowfish 鍵長は 4〜56 バイト (32〜448 ビット) である必要があります');
  }

  const bfMode = mode === 'ecb' ? Blowfish.MODE.ECB : Blowfish.MODE.CBC;
  const bf = new Blowfish(key, bfMode, Blowfish.PADDING.PKCS5);

  let iv: Uint8Array | undefined;
  if (mode === 'cbc') {
    iv = customIv || crypto.getRandomValues(new Uint8Array(8));
    if (iv.length !== 8) {
      throw new Error('Blowfish IV 長は 8 バイトである必要があります');
    }
    bf.setIv(iv);
  }

  const ciphertext = bf.encode(data);
  return { ciphertext: new Uint8Array(ciphertext), iv };
}

/**
 * Decrypt bytes using Blowfish
 */
export function decryptBlowfishBytes(
  ciphertext: Uint8Array,
  key: Uint8Array,
  mode: BlowfishMode = 'cbc',
  iv?: Uint8Array
): Uint8Array {
  if (key.length < 4 || key.length > 56) {
    throw new Error('Blowfish 鍵長は 4〜56 バイト (32〜448 ビット) である必要があります');
  }

  const bfMode = mode === 'ecb' ? Blowfish.MODE.ECB : Blowfish.MODE.CBC;
  const bf = new Blowfish(key, bfMode, Blowfish.PADDING.PKCS5);

  if (mode === 'cbc') {
    if (!iv || iv.length !== 8) {
      throw new Error('Blowfish CBC 復号には 8 バイトの IV が必要です');
    }
    bf.setIv(iv);
  }

  const decrypted = bf.decode(ciphertext, Blowfish.TYPE.UINT8_ARRAY);
  return new Uint8Array(decrypted);
}

/**
 * Encrypt text using Blowfish and output JSON envelope
 */
export async function encryptBlowfishText(
  text: string,
  options: {
    password?: string;
    rawKey?: Uint8Array;
    keyBits?: number;
    mode?: BlowfishMode;
  }
): Promise<{ resultText: string; rawKeyHex: string }> {
  const mode = options.mode || 'cbc';
  const keyBits = options.keyBits || 256;
  let keyBytes: Uint8Array;
  let saltBytes: Uint8Array | undefined;

  if (options.password) {
    saltBytes = crypto.getRandomValues(new Uint8Array(16));
    keyBytes = await deriveBlowfishKey(options.password, saltBytes, keyBits);
  } else if (options.rawKey) {
    keyBytes = options.rawKey;
  } else {
    keyBytes = crypto.getRandomValues(new Uint8Array(keyBits / 8));
  }

  const plaintextBytes = new TextEncoder().encode(text);
  const { ciphertext, iv } = encryptBlowfishBytes(plaintextBytes, keyBytes, mode);

  const pkg: BlowfishPackage = {
    format: 'blowfish-package-v1',
    mode,
    keyBits,
    saltB64: saltBytes ? bufferToBase64(saltBytes.buffer as ArrayBuffer) : undefined,
    ivB64: iv ? bufferToBase64(iv.buffer as ArrayBuffer) : undefined,
    ciphertextB64: bufferToBase64(ciphertext.buffer as ArrayBuffer),
  };

  const rawKeyHex = Array.from(keyBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    resultText: JSON.stringify(pkg, null, 2),
    rawKeyHex,
  };
}

/**
 * Decrypt text from Blowfish JSON envelope
 */
export async function decryptBlowfishText(
  packageJson: string,
  options: {
    password?: string;
    rawKey?: Uint8Array;
  }
): Promise<string> {
  let pkg: BlowfishPackage;
  try {
    pkg = JSON.parse(packageJson);
  } catch {
    throw new Error('Blowfish 暗号化パッケージ (JSON形式) ではありません');
  }

  if (pkg.format !== 'blowfish-package-v1' || !pkg.ciphertextB64) {
    throw new Error('対応していない Blowfish パッケージ形式です');
  }

  let keyBytes: Uint8Array;
  if (options.password) {
    if (!pkg.saltB64) {
      throw new Error('ソルト情報が含まれていないため、パスワード復号できません。生鍵を使用してください。');
    }
    const salt = new Uint8Array(base64ToBuffer(pkg.saltB64));
    keyBytes = await deriveBlowfishKey(options.password, salt, pkg.keyBits || 256);
  } else if (options.rawKey) {
    keyBytes = options.rawKey;
  } else {
    throw new Error('復号パスワードまたは生鍵を入力してください');
  }

  const iv = pkg.ivB64 ? new Uint8Array(base64ToBuffer(pkg.ivB64)) : undefined;
  const ciphertext = new Uint8Array(base64ToBuffer(pkg.ciphertextB64));

  const decrypted = decryptBlowfishBytes(ciphertext, keyBytes, pkg.mode, iv);
  return new TextDecoder().decode(decrypted);
}

const BLWF_MAGIC = new Uint8Array([0x42, 0x4c, 0x57, 0x46]); // "BLWF"

interface BlowfishFileHeader {
  v: 1;
  mode: BlowfishMode;
  keyBits?: number;
  filename: string;
  mimeType: string;
  saltB64?: string;
  ivB64?: string;
}

/**
 * Encrypt arbitrary binary file bytes into a compact BLWF binary envelope
 */
export async function encryptBlowfishFile(
  fileBuffer: ArrayBuffer,
  filename: string,
  mimeType: string,
  options: {
    password?: string;
    rawKey?: Uint8Array;
    keyBits?: number;
    mode?: BlowfishMode;
  }
): Promise<{ outBuffer: ArrayBuffer; outFilename: string; rawKeyHex: string }> {
  const mode = options.mode || 'cbc';
  const keyBits = options.keyBits || 256;
  let keyBytes: Uint8Array;
  let saltBytes: Uint8Array | undefined;

  if (options.password) {
    saltBytes = crypto.getRandomValues(new Uint8Array(16));
    keyBytes = await deriveBlowfishKey(options.password, saltBytes, keyBits);
  } else if (options.rawKey) {
    keyBytes = options.rawKey;
  } else {
    keyBytes = crypto.getRandomValues(new Uint8Array(keyBits / 8));
  }

  const plainBytes = new Uint8Array(fileBuffer);
  const { ciphertext, iv } = encryptBlowfishBytes(plainBytes, keyBytes, mode);

  const headerObj: BlowfishFileHeader = {
    v: 1,
    mode,
    keyBits,
    filename,
    mimeType: mimeType || 'application/octet-stream',
    saltB64: saltBytes ? bufferToBase64(saltBytes.buffer as ArrayBuffer) : undefined,
    ivB64: iv ? bufferToBase64(iv.buffer as ArrayBuffer) : undefined,
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(headerObj));

  const total = new Uint8Array(4 + 4 + headerBytes.length + ciphertext.length);
  total.set(BLWF_MAGIC, 0);
  new DataView(total.buffer).setUint32(4, headerBytes.length, false);
  total.set(headerBytes, 8);
  total.set(ciphertext, 8 + headerBytes.length);

  const rawKeyHex = Array.from(keyBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    outBuffer: total.buffer,
    outFilename: `${filename}.blowfish`,
    rawKeyHex,
  };
}

/**
 * Decrypt BLWF binary file or blowfish-package-v1 JSON file back to raw bytes
 */
export async function decryptBlowfishFile(
  fileBuffer: ArrayBuffer,
  options: {
    password?: string;
    rawKey?: Uint8Array;
  }
): Promise<{ data: Uint8Array; filename: string; mimeType: string }> {
  const bytes = new Uint8Array(fileBuffer);
  const isMagic =
    bytes.length > 8 &&
    bytes[0] === BLWF_MAGIC[0] &&
    bytes[1] === BLWF_MAGIC[1] &&
    bytes[2] === BLWF_MAGIC[2] &&
    bytes[3] === BLWF_MAGIC[3];

  if (!isMagic) {
    // Fallback to JSON package
    const text = new TextDecoder().decode(bytes);
    const plainText = await decryptBlowfishText(text, options);
    return {
      data: new TextEncoder().encode(plainText),
      filename: 'decrypted.txt',
      mimeType: 'text/plain;charset=utf-8',
    };
  }

  const headerLen = new DataView(fileBuffer, 4, 4).getUint32(0, false);
  if (headerLen <= 0 || 8 + headerLen > bytes.length) {
    throw new Error('Blowfish ファイルヘッダが破損しています');
  }
  const headerJson = new TextDecoder().decode(bytes.subarray(8, 8 + headerLen));
  const header: BlowfishFileHeader = JSON.parse(headerJson);
  const ciphertext = bytes.subarray(8 + headerLen);

  let keyBytes: Uint8Array;
  if (options.password) {
    if (!header.saltB64) {
      throw new Error('ソルト情報がないためパスワード復号できません。生鍵を指定してください');
    }
    const salt = new Uint8Array(base64ToBuffer(header.saltB64));
    keyBytes = await deriveBlowfishKey(options.password, salt, header.keyBits || 256);
  } else if (options.rawKey) {
    keyBytes = options.rawKey;
  } else {
    throw new Error('復号パスワードまたは生鍵を入力してください');
  }

  const iv = header.ivB64 ? new Uint8Array(base64ToBuffer(header.ivB64)) : undefined;
  const data = decryptBlowfishBytes(ciphertext, keyBytes, header.mode, iv);
  return {
    data,
    filename: header.filename || 'decrypted.bin',
    mimeType: header.mimeType || 'application/octet-stream',
  };
}
