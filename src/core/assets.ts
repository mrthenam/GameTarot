// Pictures the player must never see missing. Each belongs to a stop the boot waits at: the door
// screen waits for "door", stepping into the room waits for "room" (see main.ts).
import * as THREE from 'three';

export type AssetGroup = 'door' | 'room';

interface Group {
  jobs: Promise<void>[];
  done: number;
}
const groups: Record<AssetGroup, Group> = { door: { jobs: [], done: 0 }, room: { jobs: [], done: 0 } };
const TRIES = 4;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Download and decode an image (decoded off the main thread, so uploading it later is quick). */
export async function loadImage(url: string): Promise<HTMLImageElement> {
  for (let n = 1; ; n++) {
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error(`Không tải được ${url}`));
        img.src = url;
      });
      await img.decode().catch(() => {});
      return img;
    } catch (e) {
      // a phone changing cells drops a request now and then: that must not cost her a face
      if (n >= TRIES) throw e;
      await sleep(400 * n);
    }
  }
}

// the room's pictures wait their turn: on a slow line the door would otherwise share it with them
let openRoom = () => {};
const roomTurn = new Promise<void>((r) => (openRoom = r));
/** The door is up: start on the room. */
export function startRoom() {
  openRoom();
}

async function fetchFor(group: AssetGroup, url: string) {
  if (group === 'room') await roomTurn;
  return loadImage(url);
}

function track(group: AssetGroup, job: Promise<unknown>) {
  const g = groups[group];
  g.jobs.push(job.then(() => {}, (e) => console.warn(e)).then(() => void g.done++));
}

/** A texture that fills in once its image is here; `group` says which stop waits for it. */
export function loadTexture(url: string, group: AssetGroup, srgb = true, anisotropy = 8): THREE.Texture {
  const t = new THREE.Texture();
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  track(group, fetchFor(group, url).then((img) => {
    t.image = img;
    t.needsUpdate = true;
  }));
  return t;
}

/** An image needed on the CPU as well (her depth map). */
export function loadPixels(url: string, group: AssetGroup, use: (img: HTMLImageElement) => void) {
  track(group, fetchFor(group, url).then(use));
}

/** Resolves once everything in the group arrived (or failed for good: a missing picture beats a dead end). */
export async function groupReady(group: AssetGroup): Promise<void> {
  await Promise.all(groups[group].jobs);
}

/** 0..1 of the pictures in these groups that are here. */
export function progress(...names: AssetGroup[]): number {
  let total = 0, done = 0;
  for (const n of names) {
    total += groups[n].jobs.length;
    done += groups[n].done;
  }
  return total ? done / total : 1;
}
