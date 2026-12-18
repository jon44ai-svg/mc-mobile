import type { Vec3 } from '../contracts';
import { fluidCellKey } from './cells';

export class FluidCellQueue {
  readonly #cells: Vec3[] = [];
  readonly #queued = new Set<string>();
  #head = 0;

  get size(): number {
    return this.#cells.length - this.#head;
  }

  push(x: number, y: number, z: number): void {
    const key = fluidCellKey(x, y, z);
    if (this.#queued.has(key)) return;
    this.#queued.add(key);
    this.#cells.push({ x, y, z });
  }

  shift(): Vec3 | undefined {
    const cell = this.#cells[this.#head];
    if (!cell) return undefined;
    this.#head++;
    this.#queued.delete(fluidCellKey(cell.x, cell.y, cell.z));
    if (this.#head > 1024 && this.#head * 2 >= this.#cells.length) {
      this.#cells.splice(0, this.#head);
      this.#head = 0;
    }
    return cell;
  }
}
