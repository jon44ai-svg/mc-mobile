// Serialized saves, generation dirty-tracking: a throwing task resolves
// false without poisoning the chain; edits during a write stay dirty.
export interface SaveCoordinator {
  readonly dirty: boolean;
  markDirty(): void;
  requestSave(task: () => Promise<boolean>): Promise<boolean>;
}

export function createSaveCoordinator(): SaveCoordinator {
  let generation = 0;
  let savedGeneration = 0;
  let chain: Promise<boolean> = Promise.resolve(true);
  return {
    get dirty(): boolean {
      return generation !== savedGeneration;
    },
    markDirty(): void {
      generation++;
    },
    requestSave(task: () => Promise<boolean>): Promise<boolean> {
      const run = async (): Promise<boolean> => {
        const captured = generation;
        try {
          const ok = await task();
          if (ok && captured > savedGeneration) savedGeneration = captured;
          return ok;
        } catch {
          return false;
        }
      };
      chain = chain.then(run, run);
      return chain;
    },
  };
}
