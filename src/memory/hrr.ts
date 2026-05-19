import crypto from 'crypto';

export const DIMENSION = 1024;

/**
 * Encodes a string deterministically into a pseudo-random fixed-dimension unit vector.
 */
export function encode(text: string, dimension: number = DIMENSION): number[] {
  // Use SHA-256 to seed a deterministic random number generator
  const hash = crypto.createHash('sha256').update(text).digest();
  let seed = 0;
  for (let i = 0; i < hash.length; i++) {
    seed = (seed << 5) - seed + hash[i];
    seed = seed & seed; // Convert to 32bit integer
  }

  // Simple LCG for deterministic pseudo-random numbers
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  const vector = new Array(dimension);
  let sumSq = 0;
  for (let i = 0; i < dimension; i++) {
    // Normal distribution approximation (Box-Muller)
    const u1 = random();
    const u2 = random();
    const z0 = Math.sqrt(-2.0 * Math.log(u1 === 0 ? 1e-10 : u1)) * Math.cos(2.0 * Math.PI * u2);
    vector[i] = z0;
    sumSq += z0 * z0;
  }

  // Normalize
  const mag = Math.sqrt(sumSq);
  for (let i = 0; i < dimension; i++) {
    vector[i] /= mag;
  }

  return vector;
}

/**
 * Binds two vectors using circular convolution. (O(N^2), fine for N=1024)
 */
export function bind(a: number[], b: number[]): number[] {
  const n = a.length;
  const result = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      result[i] += a[j] * b[(i - j + n) % n];
    }
  }
  return normalize(result);
}

/**
 * Unbinds a vector. In HRR, the approximate inverse of a vector is its involution
 * (reversing elements from index 1 to N-1). We then bind it.
 */
export function unbind(memory: number[], key: number[]): number[] {
  const n = key.length;
  const invKey = new Array(n);
  invKey[0] = key[0];
  for (let i = 1; i < n; i++) {
    invKey[i] = key[n - i];
  }
  return bind(memory, invKey);
}

/**
 * Superposes (adds) multiple vectors and normalizes.
 */
export function superpose(vectors: number[][]): number[] {
  if (vectors.length === 0) return new Array(DIMENSION).fill(0);
  const n = vectors[0].length;
  const result = new Array(n).fill(0);
  for (const v of vectors) {
    for (let i = 0; i < n; i++) {
      result[i] += v[i];
    }
  }
  return normalize(result);
}

/**
 * Computes cosine similarity between two vectors.
 */
export function similarity(a: number[], b: number[]): number {
  let dotProd = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dotProd += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProd / (Math.sqrt(normA) * Math.sqrt(normB));
}

function normalize(v: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < v.length; i++) {
    sumSq += v[i] * v[i];
  }
  if (sumSq === 0) return v;
  const mag = Math.sqrt(sumSq);
  for (let i = 0; i < v.length; i++) {
    v[i] /= mag;
  }
  return v;
}
