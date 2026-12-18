import {
  createInputState,
  type InputSourceId,
  type InputStateApi,
  type SourceSlice,
} from './input-state-core';
import type { LookDelta, Vec2 } from '../domain/contracts';

export * from './input-state-core';

/** Compat constructor for existing `new InputState()` callers. */
export class InputState implements InputStateApi {
  readonly #impl = createInputState();
  source(id: InputSourceId): SourceSlice {
    return this.#impl.source(id);
  }
  get move(): Vec2 {
    return this.#impl.move;
  }
  set move(value: Vec2) {
    this.#impl.move = value;
  }
  get jumpHeld(): boolean {
    return this.#impl.jumpHeld;
  }
  set jumpHeld(value: boolean) {
    this.#impl.jumpHeld = value;
  }
  get downHeld(): boolean {
    return this.#impl.downHeld;
  }
  set downHeld(value: boolean) {
    this.#impl.downHeld = value;
  }
  get sprintHeld(): boolean {
    return this.#impl.sprintHeld;
  }
  set sprintHeld(value: boolean) {
    this.#impl.sprintHeld = value;
  }
  get look(): LookDelta {
    return this.#impl.look;
  }
  addLook(dx: number, dy: number): void {
    this.#impl.addLook(dx, dy);
  }
  consumeLook(): LookDelta {
    return this.#impl.consumeLook();
  }
  reset(source: InputSourceId | null = null): void {
    this.#impl.reset(source);
  }
  resetSource(source: InputSourceId): void {
    this.#impl.resetSource(source);
  }
  resetAll(): void {
    this.#impl.resetAll();
  }
}
