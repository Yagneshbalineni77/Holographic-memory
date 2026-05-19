import { prisma } from '../db.js';
import { encode, bind, unbind, superpose, similarity, DIMENSION } from './hrr.js';

const PROMOTION_THRESHOLD = 3;

interface KeyIndexEntry {
  vector: number[];
  recallCount: number;
  originalText: string;
}

export class MemoryManager {
  private userId: string;

  constructor(userId: string) {
    this.userId = userId;
  }

  /**
   * Loads the user's MemoryState from the database.
   */
  private async loadState() {
    let state = await prisma.memoryState.findUnique({
      where: { userId: this.userId }
    });

    if (!state) {
      state = await prisma.memoryState.create({
        data: {
          userId: this.userId,
          memoryVector: Array(DIMENSION).fill(0),
          keyIndex: {}
        }
      });
    }

    return {
      id: state.id,
      memoryVector: state.memoryVector as number[],
      keyIndex: state.keyIndex as Record<string, KeyIndexEntry>
    };
  }

  /**
   * Saves the updated MemoryState to the database.
   */
  private async saveState(memoryVector: number[], keyIndex: Record<string, KeyIndexEntry>) {
    await prisma.memoryState.update({
      where: { userId: this.userId },
      data: {
        memoryVector,
        keyIndex
      }
    });
  }

  /**
   * Remembers a key-value fact.
   * e.g. key="User's dog's name", value="Rex"
   */
  public async remember(key: string, value: string): Promise<void> {
    const state = await this.loadState();
    const keyIndex = state.keyIndex;
    
    // 1. Encode key and value
    const keyVec = encode(key);
    const valVec = encode(value);
    
    // 2. Bind them
    const bound = bind(keyVec, valVec);
    
    // 3. Superpose onto existing memory
    const vectorsToSuperpose = [state.memoryVector];
    
    // If we're updating an existing key, we subtract the old binding first
    if (keyIndex[key]) {
      const oldValVec = keyIndex[key].vector;
      const oldBound = bind(keyVec, oldValVec);
      // To subtract, we superpose the negative
      const negOldBound = oldBound.map(x => -x);
      vectorsToSuperpose.push(negOldBound);
    }
    
    vectorsToSuperpose.push(bound);
    const newMemory = superpose(vectorsToSuperpose);
    
    // 4. Update index
    keyIndex[key] = {
      vector: valVec,
      recallCount: keyIndex[key]?.recallCount || 0,
      originalText: value
    };
    
    await this.saveState(newMemory, keyIndex);
  }

  /**
   * Recalls the best matching value for a given query/key.
   * Also implements the promotion logic.
   */
  public async recall(query: string): Promise<string | null> {
    const state = await this.loadState();
    if (Object.keys(state.keyIndex).length === 0) return null;

    const queryVec = encode(query);
    
    // Unbind query from the superposition to get the noisy value vector
    const noisyValVec = unbind(state.memoryVector, queryVec);

    // Find the closest value in our index using cosine similarity
    let bestMatchKey = null;
    let bestMatchScore = -Infinity;

    for (const [key, entry] of Object.entries(state.keyIndex)) {
      const score = similarity(noisyValVec, entry.vector);
      if (score > bestMatchScore) {
        bestMatchScore = score;
        bestMatchKey = key;
      }
    }

    // Similarity threshold to ensure we don't return garbage
    if (!bestMatchKey || bestMatchScore < 0.3) {
      return null;
    }

    const matchedEntry = state.keyIndex[bestMatchKey];
    matchedEntry.recallCount += 1;

    // Promotion logic: if recalled >= threshold times, make it permanent
    if (matchedEntry.recallCount >= PROMOTION_THRESHOLD) {
      await this.promoteToPermanent(bestMatchKey, matchedEntry.originalText);
    } else {
      await this.saveState(state.memoryVector, state.keyIndex);
    }

    return matchedEntry.originalText;
  }

  /**
   * Forgets a specific key.
   */
  public async forget(key: string): Promise<void> {
    const state = await this.loadState();
    const entry = state.keyIndex[key];
    if (!entry) return;

    const keyVec = encode(key);
    const bound = bind(keyVec, entry.vector);
    
    // Subtract from superposition
    const negBound = bound.map(x => -x);
    const newMemory = superpose([state.memoryVector, negBound]);
    
    delete state.keyIndex[key];
    await this.saveState(newMemory, state.keyIndex);
  }

  /**
   * Promotes a fact to the PermanentContext table.
   */
  public async promoteToPermanent(key: string, value: string) {
    await prisma.permanentContext.upsert({
      where: {
        userId_key: {
          userId: this.userId,
          key: key
        }
      },
      update: { value },
      create: {
        userId: this.userId,
        key: key,
        value: value,
        source: 'promoted'
      }
    });

    // We can also forget it from the dense memory array to save space
    await this.forget(key);
  }
}
