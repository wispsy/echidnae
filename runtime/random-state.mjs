// Integer-seeded MT19937 as observed in CPython 3.14.7. See licenses/MT19937.txt.
const wordCount = 624;
const wordBytes = Uint32Array.BYTES_PER_ELEMENT;
const stateBytes = wordCount * wordBytes;
const wordMask = 0xffffffffn;

function initialize(seed, keyLength) {
  const key = new Uint32Array(keyLength);
  for (let position = 0; position < keyLength; position++) {
    key[position] = Number(seed & wordMask);
    seed >>= 32n;
  }
  const words = new Uint32Array(wordCount);
  words[0] = 19650218;
  for (let position = 1; position < wordCount; position++) {
    const previous = words[position - 1];
    words[position] = Math.imul(previous ^ (previous >>> 30), 1812433253) + position;
  }
  let position = 1;
  for (let turn = 0; turn < Math.max(wordCount, keyLength); turn++) {
    const keyIndex = turn % keyLength;
    const previous = words[position - 1];
    const mixed = words[position] ^ Math.imul(previous ^ (previous >>> 30), 1664525);
    words[position++] = mixed + key[keyIndex] + keyIndex;
    if (position === wordCount) {
      words[0] = words[wordCount - 1];
      position = 1;
    }
  }
  for (let turn = 1; turn < wordCount; turn++) {
    const previous = words[position - 1];
    const mixed = words[position] ^ Math.imul(previous ^ (previous >>> 30), 1566083941);
    words[position] = mixed - position;
    if (++position === wordCount) {
      words[0] = words[wordCount - 1];
      position = 1;
    }
  }
  words[0] = 0x80000000;
  return words;
}

function regenerate(words) {
  for (let position = 0; position < wordCount; position++) {
    const next = words[(position + 1) % wordCount];
    const pair = (words[position] & 0x80000000) | (next & 0x7fffffff);
    const rotation = pair & 1 ? 0x9908b0df : 0;
    words[position] = words[(position + 397) % wordCount] ^ (pair >>> 1) ^ rotation;
  }
}

function temper(word) {
  word ^= word >>> 11;
  word ^= (word << 7) & 0x9d2c5680;
  word ^= (word << 15) & 0xefc60000;
  return word ^ (word >>> 18);
}

export class SeededRandomState {
  static storageBytes = 64 + stateBytes;
  #words;
  #cursor = wordCount;

  static create(seed, memory, charge) {
    if (seed < 0n) seed = -seed;
    const keyLength = Math.ceil(seed.toString(2).length / 32);
    charge(4 * wordCount + keyLength * keyLength);
    const release = memory.external(wordBytes * keyLength);
    try { return memory.allocate(this.storageBytes, [], () => new SeededRandomState(seed, keyLength)); }
    finally { release(false); }
  }

  constructor(seed, keyLength) {
    this.#words = initialize(seed, keyLength);
  }

  draw(count, memory, charge, finish) {
    let cursor = this.#cursor;
    let words = this.#words;
    const regenerateNeeded = cursor + count > wordCount;
    charge(5 * count + (regenerateNeeded ? 4 * wordCount : 0));
    const release = memory.external(wordBytes * count + (regenerateNeeded ? stateBytes : 0));
    try {
      const output = new Uint32Array(count);
      for (let index = 0; index < count; index++) {
        if (cursor === wordCount) {
          words = words.slice();
          regenerate(words);
          cursor = 0;
        }
        output[index] = temper(words[cursor++]);
      }
      const result = finish(output);
      this.#words = words;
      this.#cursor = cursor;
      return result;
    } finally {
      release(false);
    }
  }
}
