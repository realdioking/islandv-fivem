import { defineConfig } from 'vitest/config';

// vitest 5 nutzt beim Anzeigen von Fehlern Map.groupBy (erst ab Node 21). Unter Node 20 stürzte der
// Reporter genau dann ab, wenn ein Test fehlschlug – die Fehlermeldung ging verloren.
const M = Map as unknown as { groupBy?: unknown };
if (typeof M.groupBy !== 'function') {
  M.groupBy = <K, V>(items: Iterable<V>, key: (v: V, i: number) => K): Map<K, V[]> => {
    const m = new Map<K, V[]>();
    let i = 0;
    for (const v of items) {
      const k = key(v, i++);
      const list = m.get(k);
      if (list) list.push(v);
      else m.set(k, [v]);
    }
    return m;
  };
}

export default defineConfig({ test: { include: ['tests/**/*.test.ts'], environment: 'node', setupFiles: ['tests/support/sql-record.ts'] } });
