/**
 * Pictures the canvas backend can paint right away. Whoever draws a scene with
 * images holds them for as long as it needs them, and the last one to let go
 * frees the memory.
 */
interface Entry {
  image: HTMLImageElement;
  loaded: boolean;
  ready: Promise<boolean>;
  holders: number;
}

const entries = new Map<string, Entry>();

export function holdImage(src: string): { ready: Promise<boolean>; release: () => void } {
  let entry = entries.get(src);
  if (!entry) {
    const image = new Image();
    const created: Entry = {
      image,
      loaded: false,
      holders: 0,
      ready: new Promise((resolve) => {
        image.onload = () => {
          created.loaded = true;
          resolve(true);
        };
        image.onerror = () => resolve(false);
      }),
    };
    image.src = src;
    entries.set(src, created);
    entry = created;
  }
  const held = entry;
  held.holders += 1;
  let released = false;
  return {
    ready: held.ready,
    release: () => {
      if (released) return;
      released = true;
      held.holders -= 1;
      if (held.holders === 0 && entries.get(src) === held) entries.delete(src);
    },
  };
}

export function loadedImage(src: string): HTMLImageElement | null {
  const entry = entries.get(src);
  return entry?.loaded ? entry.image : null;
}
