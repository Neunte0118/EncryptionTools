export type ClassicalCipherAlgorithm =
  | 'caesar'
  | 'vigenere'
  | 'affine'
  | 'atbash'
  | 'rot13'
  | 'rot47'
  | 'railfence'
  | 'playfair';

export const AFFINE_VALID_A = [1, 3, 5, 7, 9, 11, 15, 17, 19, 21, 23, 25];

const ENGLISH_FREQ = [
  0.08167, 0.01492, 0.02782, 0.04253, 0.12702, 0.02228, 0.02015, 0.06094, 0.06966,
  0.00153, 0.00772, 0.04025, 0.02406, 0.06749, 0.07507, 0.01929, 0.00095, 0.05987,
  0.06327, 0.09056, 0.02758, 0.00978, 0.0236, 0.0015, 0.01974, 0.00074,
];

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function modInverse(a: number, m: number): number {
  const normalized = mod(a, m);
  for (let x = 1; x < m; x++) {
    if ((normalized * x) % m === 1) return x;
  }
  throw new Error(`${a} は ${m} と互いに素ではありません`);
}

export function caesarCipher(text: string, shift: number, decrypt = false): string {
  const s = decrypt ? mod(-shift, 26) : mod(shift, 26);
  return text.replace(/[a-zA-Z]/g, (ch) => {
    const base = ch >= 'a' ? 97 : 65;
    return String.fromCharCode(base + mod(ch.charCodeAt(0) - base + s, 26));
  });
}

export function bruteForceCaesar(
  ciphertext: string
): Array<{ shift: number; text: string; score: number }> {
  const results: Array<{ shift: number; text: string; score: number }> = [];
  for (let shift = 1; shift <= 25; shift++) {
    const decoded = caesarCipher(ciphertext, shift, true);
    let score = 0;
    let letters = 0;
    for (const ch of decoded.toUpperCase()) {
      const code = ch.charCodeAt(0);
      if (code >= 65 && code <= 90) {
        score += ENGLISH_FREQ[code - 65];
        letters++;
      }
    }
    const normalizedScore = letters > 0 ? Math.round((score / letters) * 1000) : 0;
    results.push({ shift, text: decoded, score: normalizedScore });
  }
  return results.sort((a, b) => b.score - a.score);
}

export function vigenereCipher(text: string, keyword: string, decrypt = false): string {
  const key = keyword.toUpperCase().replace(/[^A-Z]/g, '');
  if (!key) throw new Error('キーワードに英字（A-Z）を1文字以上入力してください');

  let keyIdx = 0;
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      const base = code >= 97 ? 97 : 65;
      const shift = key.charCodeAt(keyIdx % key.length) - 65;
      const offset = decrypt ? -shift : shift;
      out += String.fromCharCode(base + mod(code - base + offset, 26));
      keyIdx++;
    } else {
      out += ch;
    }
  }
  return out;
}

export function affineCipher(text: string, a: number, b: number, decrypt = false): string {
  if (!AFFINE_VALID_A.includes(a)) {
    throw new Error('乗数 a は 26 と互いに素である必要があります');
  }
  const aInv = decrypt ? modInverse(a, 26) : 1;
  return text.replace(/[a-zA-Z]/g, (ch) => {
    const base = ch >= 'a' ? 97 : 65;
    const x = ch.charCodeAt(0) - base;
    const y = decrypt ? mod(aInv * (x - b), 26) : mod(a * x + b, 26);
    return String.fromCharCode(base + y);
  });
}

export function atbashCipher(text: string): string {
  return text.replace(/[a-zA-Z]/g, (ch) => {
    const base = ch >= 'a' ? 97 : 65;
    return String.fromCharCode(base + (25 - (ch.charCodeAt(0) - base)));
  });
}

export function rot47Cipher(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 33 && code <= 126) {
      out += String.fromCharCode(33 + mod(code - 33 + 47, 94));
    } else {
      out += text[i];
    }
  }
  return out;
}

export function railFenceCipher(
  text: string,
  rails: number,
  decrypt = false
): { output: string; grid: string[][] } {
  const numRails = Math.max(2, Math.min(12, Math.floor(rails)));
  if (text.length === 0) return { output: '', grid: [] };

  const grid: string[][] = Array.from({ length: numRails }, () =>
    Array(text.length).fill('')
  );

  // Determine zig-zag row sequence
  const rowPattern: number[] = [];
  let rail = 0;
  let dir = 1;
  for (let i = 0; i < text.length; i++) {
    rowPattern.push(rail);
    if (rail === 0) dir = 1;
    else if (rail === numRails - 1) dir = -1;
    rail += dir;
  }

  if (!decrypt) {
    for (let i = 0; i < text.length; i++) {
      grid[rowPattern[i]][i] = text[i];
    }
    const output = grid.map((r) => r.join('')).join('');
    return { output, grid };
  }

  // Decrypt: mark positions, fill row by row, then read zig-zag
  const rowCounts = Array(numRails).fill(0);
  for (const r of rowPattern) rowCounts[r]++;

  const rowChars: string[][] = [];
  let cursor = 0;
  for (let r = 0; r < numRails; r++) {
    rowChars.push(text.slice(cursor, cursor + rowCounts[r]).split(''));
    cursor += rowCounts[r];
  }

  const rowIndex = Array(numRails).fill(0);
  let output = '';
  for (let i = 0; i < text.length; i++) {
    const r = rowPattern[i];
    const ch = rowChars[r][rowIndex[r]++] ?? '';
    grid[r][i] = ch;
    output += ch;
  }

  return { output, grid };
}

export function buildPlayfairMatrix(keyword: string): string[][] {
  const clean = (keyword + 'ABCDEFGHIKLMNOPQRSTUVWXYZ')
    .toUpperCase()
    .replace(/J/g, 'I')
    .replace(/[^A-Z]/g, '');

  const seen = new Set<string>();
  const letters: string[] = [];
  for (const ch of clean) {
    if (!seen.has(ch)) {
      seen.add(ch);
      letters.push(ch);
    }
  }

  const matrix: string[][] = [];
  for (let r = 0; r < 5; r++) {
    matrix.push(letters.slice(r * 5, r * 5 + 5));
  }
  return matrix;
}

export function playfairCipher(
  text: string,
  keyword: string,
  decrypt = false
): { output: string; matrix: string[][] } {
  const matrix = buildPlayfairMatrix(keyword);
  const pos = new Map<string, [number, number]>();
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      pos.set(matrix[r][c], [r, c]);
    }
  }

  const cleanInput = text.toUpperCase().replace(/J/g, 'I').replace(/[^A-Z]/g, '');
  if (!cleanInput) return { output: '', matrix };

  const digraphs: [string, string][] = [];
  if (!decrypt) {
    let i = 0;
    while (i < cleanInput.length) {
      const a = cleanInput[i];
      const b = cleanInput[i + 1];
      if (!b) {
        digraphs.push([a, a === 'X' ? 'Q' : 'X']);
        i += 1;
      } else if (a === b) {
        digraphs.push([a, a === 'X' ? 'Q' : 'X']);
        i += 1;
      } else {
        digraphs.push([a, b]);
        i += 2;
      }
    }
  } else {
    if (cleanInput.length % 2 !== 0) {
      throw new Error('プレイフェア復号には偶数文字の暗号文が必要です');
    }
    for (let i = 0; i < cleanInput.length; i += 2) {
      digraphs.push([cleanInput[i], cleanInput[i + 1]]);
    }
  }

  const step = decrypt ? 4 : 1;
  const outPairs: string[] = [];
  for (const [a, b] of digraphs) {
    const [r1, c1] = pos.get(a)!;
    const [r2, c2] = pos.get(b)!;
    if (r1 === r2) {
      outPairs.push(matrix[r1][(c1 + step) % 5] + matrix[r2][(c2 + step) % 5]);
    } else if (c1 === c2) {
      outPairs.push(matrix[(r1 + step) % 5][c1] + matrix[(r2 + step) % 5][c2]);
    } else {
      outPairs.push(matrix[r1][c2] + matrix[r2][c1]);
    }
  }

  return { output: outPairs.join(' '), matrix };
}
