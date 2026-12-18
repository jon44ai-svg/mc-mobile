/**
 * Fixed-capacity ring buffer: O(1) push, oldest evicted, evictions counted
 * so an export can honestly say how much history was lost.
 */
export class RingBuffer<T> {
  readonly #capacity: number;
  readonly #items: ({ readonly value: T } | undefined)[];
  #head = 0; // index of oldest item
  #size = 0;
  #dropped = 0;

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError(`capacity must be >= 1, got ${capacity}`);
    this.#capacity = capacity;
    this.#items = Array.from({ length: capacity }, () => undefined);
  }

  get capacity(): number {
    return this.#capacity;
  }

  get size(): number {
    return this.#size;
  }

  /** Total items evicted because the buffer was full. */
  get dropped(): number {
    return this.#dropped;
  }

  push(item: T): void {
    if (this.#size < this.#capacity) {
      this.#items[(this.#head + this.#size) % this.#capacity] = { value: item };
      this.#size++;
    } else {
      this.#items[this.#head] = { value: item };
      this.#head = (this.#head + 1) % this.#capacity;
      this.#dropped++;
    }
  }

  /** Oldest → newest snapshot. */
  toArray(): T[] {
    const out: T[] = [];
    for (let i = 0; i < this.#size; i++) {
      const slot = this.#items[(this.#head + i) % this.#capacity];
      if (slot) out.push(slot.value);
    }
    return out;
  }

  clear(): void {
    this.#items.fill(undefined);
    this.#head = 0;
    this.#size = 0;
    this.#dropped = 0;
  }
}
