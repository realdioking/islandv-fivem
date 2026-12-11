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
