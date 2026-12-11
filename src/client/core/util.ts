/** Kleine Hilfen für Client-Module. */
export const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function loadModel(model: number | string, timeoutMs = 10_000): Promise<boolean> {
  RequestModel(model);
  const until = GetGameTimer() + timeoutMs;
  while (!HasModelLoaded(model)) {
    if (GetGameTimer() > until) return false;
    await delay(0);
  }
  return true;
}

/** Animations-Dictionary laden (wartet höchstens timeoutMs). */
export async function loadAnimDict(dict: string, timeoutMs = 3000): Promise<boolean> {
  if (!DoesAnimDictExist(dict)) return false;
  RequestAnimDict(dict);
  const until = GetGameTimer() + timeoutMs;
  while (!HasAnimDictLoaded(dict)) {
    if (GetGameTimer() > until) return false;
    await delay(0);
  }
  return true;
}

/** Ped eines Spielers per Server-ID (0, wenn nicht im Streamingbereich). */
export function pedOfServerId(id: number): number {
  const pl = GetPlayerFromServerId(Number(id));
  return pl === -1 ? 0 : GetPlayerPed(pl);
}

/** Abstand zweier Punkte (x, y, z). */
export function distance3(a: readonly number[], b: readonly number[]): number {
  return Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
}
