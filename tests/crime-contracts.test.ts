import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/* Erfolge (ACH): Aufrufe mitschreiben */
const ach = vi.hoisted(() => ({ calls: [] as [number, string][] }));
vi.mock('../src/server/character/achievements', async (orig) => ({
  ...(await orig<typeof import('../src/server/character/achievements')>()),
  trackAchievementById: async (id: number, stat: string) => void ach.calls.push([id, stat]),
}));

/**
 * CRIME1 Auftragsbrett (13.12.2026, src/server/crime/contracts*.ts): Treuhand beim Einstellen, Annehmen, Bestätigen mit
 * Gebühr, Zurückziehen, Ablauf, Streitfall, Team-Entscheidung, Meldungen, Pseudonyme. Datenbank im Speicher nachgebildet.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/* ---------- Tabellen im Speicher ---------- */
interface K {
  id: number;
  poster_character_id: number;
  poster_account_id: number;
  title: string;
  description: string;
  reward: number;
  escrow: number;
  fee_percent: number;
  max_takers: number;
  paid_from: string;
  status: string;
  created_at: Date;
  expires_at: Date;
  closed_at: Date | null;
  closed_by: number | null;
  close_reason: string | null;
}
let aliases: { character_id: number; alias: string }[] = [];
let contracts: K[] = [];
let takers: { contract_id: number; character_id: number; account_id: number; status: string; payout: number; accepted_at: number }[] = [];
let messages: { id: number; contract_id: number; character_id: number; text: string; created_at: Date }[] = [];
let reports: { contract_id: number; reporter_character_id: number; reason: string; handled_at: Date | null }[] = [];
let bank: Map<number, number>;
let failInsert = false;
let seq = 0;

const activeCount = (id: number) => takers.filter((t) => t.contract_id === id && t.status === 'active').length;
const withTakers = (k: K) => ({ ...k, takers: activeCount(k.id) });
const fakeDb = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    const now = Date.now();
    const out = (rows: unknown[]) => rows as T[];
    if (sql.startsWith('SELECT `alias` FROM `darknet_aliases`')) return out(aliases.filter((a) => a.character_id === p[0]));
    if (sql.includes('FROM `darknet_aliases` WHERE `character_id` IN')) return out(aliases.filter((a) => p.includes(a.character_id)));
    if (sql.includes("FROM `darknet_contracts` c WHERE c.`status` = 'open' AND c.`expires_at` > NOW()"))
      return out(contracts.filter((k) => k.status === 'open' && k.expires_at.getTime() > now && k.poster_character_id !== p[0]).map(withTakers).reverse());
    if (sql.includes('FROM `darknet_contracts` c WHERE c.`poster_character_id` = ?')) return out(contracts.filter((k) => k.poster_character_id === p[0]).map(withTakers).reverse());
    if (sql.includes('FROM `darknet_contract_takers` k JOIN `darknet_contracts` c') && sql.includes('COUNT(*)'))
      return out([{ n: takers.filter((t) => t.character_id === p[0] && t.status === 'active' && ['open', 'disputed'].includes(contracts.find((k) => k.id === t.contract_id)!.status)).length }]);
    if (sql.includes('FROM `darknet_contract_takers` k JOIN `darknet_contracts` c'))
      return out(takers.filter((t) => t.character_id === p[0]).map((t) => ({ ...withTakers(contracts.find((k) => k.id === t.contract_id)!), my_status: t.status, payout: t.payout })));
    if (sql.includes('FROM `darknet_contracts` WHERE `id` = ?')) return out(contracts.filter((k) => k.id === p[0]).map((k) => ({ ...k })));
    if (sql.includes('FROM `darknet_contract_takers` WHERE `contract_id` = ?'))
      return out(takers.filter((t) => t.contract_id === p[0]).sort((a, b) => a.accepted_at - b.accepted_at).map((t) => ({ ...t })));
    if (sql.includes('COUNT(*) AS `n` FROM `darknet_contracts` WHERE `poster_character_id` = ?'))
      return out([{ n: contracts.filter((k) => k.poster_character_id === p[0] && ['open', 'disputed'].includes(k.status)).length }]);
    if (sql.includes('COUNT(*) AS `n` FROM `darknet_contract_messages`')) return out([{ n: messages.filter((m) => m.contract_id === p[0]).length }]);
    if (sql.includes('FROM `darknet_contract_messages` WHERE `contract_id` = ?')) return out(messages.filter((m) => m.contract_id === p[0]).reverse());
    if (sql.includes("WHERE `status` = 'open' AND `expires_at` <= NOW()")) return out(contracts.filter((k) => k.status === 'open' && k.expires_at.getTime() <= now));
    if (sql.startsWith('SELECT `moneyBank` FROM `characters`')) return out([{ moneyBank: bank.get(Number(p[0])) ?? 0 }]);
    if (sql.includes('SELECT `firstname`, `lastname`, `account_id` FROM `characters`')) return out([{ firstname: 'Echt', lastname: `Name${String(p[0])}`, account_id: Number(p[0]) / 10 }]);
    if (sql.includes('FROM `darknet_contract_reports` WHERE `contract_id` = ?')) return out([{ n: reports.filter((r) => r.contract_id === p[0] && !r.handled_at).length }]);
    if (sql.includes('FROM `darknet_contract_reports` r')) return out([]);
    if (sql.includes("FROM `darknet_contracts` WHERE `status` = 'disputed'")) return out(contracts.filter((k) => k.status === 'disputed'));
    return [];
  },
  async execute(sql: string, p: readonly SqlParam[] = []) {
    const r = (affectedRows: number, insertId = 0) => ({ affectedRows, insertId });
    if (sql.startsWith('INSERT IGNORE INTO `darknet_aliases`')) {
      if (aliases.some((a) => a.character_id === p[0] || a.alias === p[1])) return r(0);
      aliases.push({ character_id: Number(p[0]), alias: String(p[1]) });
      return r(1);
    }
    if (sql.startsWith('INSERT INTO `darknet_contracts`')) {
      if (failInsert) throw new Error('DB weg');
      const id = ++seq;
      const [poster, acc, title, description, reward, escrow, fee, max, from, hours] = p as unknown as [number, number, string, string, number, number, number, number, string, number];
      contracts.push({ id, poster_character_id: poster, poster_account_id: acc, title, description, reward, escrow, fee_percent: fee, max_takers: max, paid_from: from, status: 'open', created_at: new Date(), expires_at: new Date(Date.now() + hours * 3_600_000), closed_at: null, closed_by: null, close_reason: null });
      return r(1, id);
    }
    if (sql.startsWith('INSERT INTO `darknet_contract_takers`')) {
      const t = takers.find((x) => x.contract_id === p[0] && x.character_id === p[1]);
      if (t) t.status = 'active';
      else takers.push({ contract_id: Number(p[0]), character_id: Number(p[1]), account_id: Number(p[2]), status: 'active', payout: 0, accepted_at: takers.length });
      return r(1);
    }
    if (sql.startsWith("UPDATE `darknet_contract_takers` SET `status` = 'withdrawn'")) {
      const t = takers.find((x) => x.contract_id === p[0] && x.character_id === p[1] && x.status === 'active');
      if (t) t.status = 'withdrawn';
      return r(t ? 1 : 0);
    }
    if (sql.startsWith("UPDATE `darknet_contract_takers` SET `status` = 'paid'")) {
      const t = takers.find((x) => x.contract_id === p[1] && x.character_id === p[2])!;
      Object.assign(t, { status: 'paid', payout: p[0] });
      return r(1);
    }
    if (sql.startsWith('UPDATE `darknet_contracts` SET `status` = ?, `escrow` = 0')) {
      const k = contracts.find((x) => x.id === p[3] && x.escrow === p[4]);
      if (k) Object.assign(k, { status: p[0], escrow: 0, closed_at: new Date(), closed_by: p[1], close_reason: p[2] });
      return r(k ? 1 : 0);
    }
    if (sql.startsWith("UPDATE `darknet_contracts` SET `status` = 'disputed'")) {
      const k = contracts.find((x) => x.id === p[0] && x.status === 'open');
      if (k) k.status = 'disputed';
      return r(k ? 1 : 0);
    }
    if (sql.startsWith('UPDATE `characters` SET `moneyBank` = `moneyBank` + ?')) {
      bank.set(Number(p[1]), (bank.get(Number(p[1])) ?? 0) + Number(p[0]));
      return r(1);
    }
    if (sql.startsWith('INSERT INTO `darknet_contract_messages`')) {
      messages.push({ id: messages.length + 1, contract_id: Number(p[0]), character_id: Number(p[1]), text: String(p[2]), created_at: new Date() });
      return r(1, messages.length);
    }
    if (sql.startsWith('INSERT IGNORE INTO `darknet_contract_reports`')) {
      if (reports.some((x) => x.contract_id === p[0] && x.reporter_character_id === p[1])) return r(0);
      reports.push({ contract_id: Number(p[0]), reporter_character_id: Number(p[1]), reason: String(p[3]), handled_at: null });
      return r(1);
    }
    if (sql.startsWith('UPDATE `darknet_contract_reports` SET `handled_at`')) {
      let n = 0;
      for (const x of reports) if (x.contract_id === p[1] && !x.handled_at) (x.handled_at = new Date()), n++;
      return r(n);
    }
    return r(1);
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let C: typeof import('../src/server/crime/contracts');
let core: typeof import('../src/server/crime/contracts-core');
let E: typeof import('../src/server/core/events');
let settings: typeof import('../src/server/core/server-settings');
let registry: typeof import('../src/server/chat/registry');
let gang: Ch; // src 1, Gang (Fraktion 12) mit Tablet – Auftraggeber
let civ: Ch; // src 2, Zivilist mit Tablet – Auftragnehmer
let civ2: Ch; // src 3, Zivilist mit Tablet
let cop: Ch; // src 4, SAPD mit Tablet
let admin: Ch; // src 5, Team (Rang 3)

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = (src: number) => {
  const e = to(src, 'laptop_contracts_setData').filter((x) => x.args[0] === 'data').at(-1);
  return e ? (JSON.parse(String(e.args[1])) as { info: Record<string, unknown>; board: Row[]; posted: Row[]; taken: Row[] }) : undefined;
};
const lastDetail = (src: number) => {
  const e = to(src, 'laptop_contracts_setData').filter((x) => x.args[0] === 'detail').at(-1);
  return e ? (JSON.parse(String(e.args[1])) as Row & { messages: Row[]; takers: Row[] }) : undefined;
};
const create = (src: number, reward: unknown = 1000, source = 'bank', maxTakers = 1, hours = 24) =>
  call('laptop_contracts_create', src, 'Paket abholen', 'Paket in Paleto abholen und bringen', reward, hours, maxTakers, source);
const team = async (c: Ch, message: string) => {
  const words = message.split(' ');
  await registry.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  C = await import('../src/server/crime/contracts');
  core = await import('../src/server/crime/contracts-core');
  E = await import('../src/server/core/events');
  settings = await import('../src/server/core/server-settings');
  registry = await import('../src/server/chat/registry');
  C.registerCrimeContracts();
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, fraction: number, level = 0): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fraction;
    c.inv.addItem(3, 1);
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  gang = mk(1, 'Gina', 12);
  civ = mk(2, 'Carlo', 0);
  civ2 = mk(3, 'Cleo', 0);
  cop = mk(4, 'Paul', 2);
  admin = mk(5, 'Ada', 0, 3);
});

beforeEach(() => {
  ach.calls.length = 0;
  emitted.length = 0;
  aliases = [];
  contracts = [];
  takers = [];
  messages = [];
  reports = [];
  bank = new Map();
  failInsert = false;
  seq = 0;
  settings.resetSettingValues();
  C.clearContractState();
  for (const c of [gang, civ, civ2, cop, admin]) {
    E.clearPlayerEventState(c.player);
    c.moneyBank = 5000;
    c.moneyHand = 0;
    if (!chars.characters.has(c.accountId)) chars.characters.set(c.accountId, c);
  }
});

describe('Regeln (contracts-core)', () => {
  const l = { minReward: 500, maxReward: 10_000, minHours: 1, maxHours: 72, maxTakers: 3 };
  it('Eingaben werden geprüft und bereinigt', () => {
    expect(core.validateContract({ title: '  Paket  ', description: 'Paket holen und bringen', reward: 1000.5, hours: 24, maxTakers: 2, source: 'cash' }, l)).toEqual({
      title: 'Paket',
      description: 'Paket holen und bringen',
      reward: 1001,
      hours: 24,
      maxTakers: 2,
      source: 'cash',
    });
    expect(core.validateContract({ title: 'Ab', description: 'Paket holen und bringen', reward: 1000, hours: 24, maxTakers: 1, source: 'bank' }, l)).toContain('Titel');
    expect(core.validateContract({ title: 'Paket', description: 'Paket holen und bringen', reward: 100, hours: 24, maxTakers: 1, source: 'bank' }, l)).toContain('Belohnung');
    expect(core.validateContract({ title: 'Paket', description: 'Paket holen und bringen', reward: 1000, hours: 100, maxTakers: 1, source: 'bank' }, l)).toContain('Laufzeit');
    expect(core.validateContract({ title: 'Paket', description: 'Paket holen und bringen', reward: 1000, hours: 2, maxTakers: 4, source: 'bank' }, l)).toContain('Auftragnehmer');
    expect(core.validateContract({ title: 'Paket', description: 'Paket holen und bringen', reward: 1000, hours: 2, maxTakers: 1, source: 'gold' }, l)).toContain('Zahlungsweg');
  });
  it('Aufteilung erzeugt nie mehr Geld als die Treuhand', () => {
    expect(core.splitPayout(1000, 5, 1)).toEqual({ fee: 50, each: 950, rest: 0 });
    expect(core.splitPayout(1000, 5, 3)).toEqual({ fee: 50, each: 316, rest: 2 });
    for (const [reward, fee, n] of [[777, 7, 3], [501, 0, 2], [999_999, 50, 7]] as const) {
      const s = core.splitPayout(reward, fee, n);
      expect(s.fee + s.each * n + s.rest).toBe(reward);
    }
  });
  it('Pseudonym aus festen Wortlisten', () => {
    expect(core.randomAlias(() => 0)).toBe('Stiller Fuchs 10');
  });
});

describe('Einstellen (Treuhand)', () => {
  it('Belohnung sofort vom Konto eingezogen, Brett zeigt nur das Pseudonym', async () => {
    await create(1, 1000);
    expect(gang.moneyBank).toBe(4000);
    expect(contracts[0]).toMatchObject({ poster_character_id: 100, reward: 1000, escrow: 1000, fee_percent: 5, max_takers: 1, paid_from: 'bank', status: 'open' });
    await call('laptop_contracts_open', 2);
    const board = lastData(2)!.board;
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({ reward: 1000, netEach: 950, poster: aliases[0]!.alias });
    expect(JSON.stringify(lastData(2))).not.toContain('Gina');
    expect(lastData(1)!.board).toHaveLength(0); // eigener Auftrag nicht im Brett
  });
  it('bar bezahlen, zu wenig Geld → nichts gebucht', async () => {
    gang.moneyHand = 600;
    await create(1, 1000, 'cash');
    expect(contracts).toHaveLength(0);
    expect(texts(1).at(-1)).toContain('Bargeld');
    await create(1, 600, 'cash');
    expect(gang.moneyHand).toBe(0);
    expect(contracts[0]!.paid_from).toBe('cash');
  });
  it('Speicherfehler nach dem Einzug → sofortige Erstattung', async () => {
    failInsert = true;
    await create(1, 1000);
    expect(gang.moneyBank).toBe(5000);
    expect(texts(1).some((t) => t.includes('erstattet'))).toBe(true);
  });
  it('Grenzen: max. offene Aufträge, Abstand zwischen zwei Aufträgen', async () => {
    await settings.setSetting(fakeDb as unknown as Queryable, 'contracts.postCooldownSeconds', 0, 1);
    await settings.setSetting(fakeDb as unknown as Queryable, 'contracts.maxOpen', 2, 1);
    await create(1, 500);
    await create(1, 500);
    await create(1, 500);
    expect(contracts).toHaveLength(2);
    expect(texts(1).at(-1)).toContain('bereits 2 offene');
    settings.resetSettingValues();
    C.clearContractState();
    contracts = [];
    await create(1, 500);
    await create(1, 500);
    expect(contracts).toHaveLength(1);
    expect(texts(1).at(-1)).toContain('Bitte warte');
  });
  it('Zugriff: Gang immer, Zivilisten per Einstellung, Staatsfraktion nie', async () => {
    await create(4, 1000);
    expect(contracts).toHaveLength(0);
    expect(texts(4).at(-1)).toContain('nicht zugänglich');
    await settings.setSetting(fakeDb as unknown as Queryable, 'contracts.civilians', false, 1);
    await create(2, 1000);
    expect(contracts).toHaveLength(0);
    await create(1, 1000);
    expect(contracts).toHaveLength(1);
    expect(C.contractsAppVisible(civ)).toBe(false);
    expect(C.contractsAppVisible(gang)).toBe(true);
  });
});

describe('Annehmen, Bestätigen, Zurückziehen', () => {
  it('Annehmen → Bestätigen: Auszahlung abzüglich 5 % Gebühr, genau einmal', async () => {
    await create(1, 1000);
    await call('laptop_contracts_accept', 2, 1);
    expect(takers).toHaveLength(1);
    expect(texts(1).some((t) => t.includes('hat deinen Auftrag #1') && !t.includes('Carlo'))).toBe(true);
    await call('laptop_contracts_accept', 3, 1);
    expect(texts(3).at(-1)).toBe('Der Auftrag ist bereits vergeben.');
    await call('laptop_contracts_confirm', 2, 1); // Auftragnehmer darf nicht bestätigen
    expect(civ.moneyBank).toBe(5000);
    await call('laptop_contracts_confirm', 1, 1);
    expect(civ.moneyBank).toBe(5950);
    expect(bank.get(200)).toBe(950); // DB-Buchung in der Transaktion
    expect(contracts[0]).toMatchObject({ status: 'completed', escrow: 0 });
    expect(takers[0]).toMatchObject({ status: 'paid', payout: 950 });
    await call('laptop_contracts_confirm', 1, 1);
    expect(civ.moneyBank).toBe(5950);
    expect(texts(1).at(-1)).toContain('bereits abgeschlossen');
    expect(ach.calls).toEqual([[200, 'contractsDone']]); // Erfolge (ACH): nur der Auftragnehmer, genau einmal
  });
  it('eigenen Auftrag nicht annehmen; mehrere Auftragnehmer teilen sich die Belohnung', async () => {
    await create(1, 1000, 'bank', 2);
    await call('laptop_contracts_accept', 1, 1);
    expect(texts(1).at(-1)).toContain('eigenen Auftrag');
    await call('laptop_contracts_accept', 2, 1);
    await call('laptop_contracts_accept', 3, 1);
    await call('laptop_contracts_confirm', 1, 1);
    expect(civ.moneyBank).toBe(5475);
    expect(civ2.moneyBank).toBe(5475);
    expect(ach.calls).toEqual([[200, 'contractsDone'], [300, 'contractsDone']]);
  });
  it('Zurückziehen nur ohne Auftragnehmer → volle Erstattung; zurückgegebener Auftrag wieder frei', async () => {
    await create(1, 1000);
    await call('laptop_contracts_accept', 2, 1);
    await call('laptop_contracts_cancel', 1, 1);
    expect(gang.moneyBank).toBe(4000);
    expect(texts(1).at(-1)).toContain('bereits angenommen');
    await call('laptop_contracts_withdraw', 2, 1);
    expect(takers[0]!.status).toBe('withdrawn');
    await call('laptop_contracts_cancel', 1, 1);
    expect(gang.moneyBank).toBe(5000);
    expect(contracts[0]).toMatchObject({ status: 'cancelled', escrow: 0 });
    expect(ach.calls).toEqual([]); // Erfolge (ACH): Zurückziehen/Erstattung zählt nicht
  });
  it('Auszahlung an einen Offline-Auftragnehmer nur in der Datenbank', async () => {
    await create(1, 1000);
    await call('laptop_contracts_accept', 2, 1);
    chars.characters.delete(civ.accountId);
    await call('laptop_contracts_confirm', 1, 1);
    expect(bank.get(200)).toBe(950);
    expect(civ.moneyBank).toBe(5000);
    expect(ach.calls).toEqual([[200, 'contractsDone']]); // Erfolge (ACH): auch offline (trackAchievementById)
  });
});

describe('Ablauf, Streitfall, Team', () => {
  it('Ablauf ohne Auftragnehmer → Erstattung; mit Auftragnehmer → Streitfall', async () => {
    await create(1, 1000);
    C.clearContractState();
    await create(1, 2000);
    await call('laptop_contracts_accept', 2, 2);
    for (const k of contracts) k.expires_at = new Date(Date.now() - 1000);
    expect(await C.expireContracts()).toBe(2);
    expect(contracts[0]).toMatchObject({ status: 'expired', escrow: 0 });
    expect(contracts[1]).toMatchObject({ status: 'disputed', escrow: 2000 });
    expect(gang.moneyBank).toBe(3000); // 1000 zurück, 2000 weiter in Treuhand
    expect(texts(5).some((t) => t.includes('Streitfall: /auftrag 2'))).toBe(true);
    // Auftraggeber kann im Streitfall noch bestätigen
    await call('laptop_contracts_confirm', 1, 2);
    expect(civ.moneyBank).toBe(5000 + 1900);
  });
  it('Gesamtprüfung 13.12.2026: Streitfall und Zurückgeben gleichzeitig → nie ein Streitfall ohne Auftragnehmer', async () => {
    await create(1, 1000);
    await call('laptop_contracts_accept', 2, 1);
    const [d, w] = await Promise.all([C.disputeContract(civ, 1), C.withdrawContract(civ, 1)]);
    expect(d).toBeNull();
    expect(w).toContain('gerade bearbeitet'); // Sperre: Zurückgeben wartet nicht dazwischen
    expect(contracts[0]!.status).toBe('disputed');
    expect(activeCount(1)).toBe(1);
  });
  it('Gesamtprüfung 13.12.2026: Streitfall ohne aktive Auftragnehmer bleibt offen', async () => {
    await create(1, 1000);
    await call('laptop_contracts_accept', 2, 1);
    expect(await C.withdrawContract(civ, 1)).toBeNull();
    expect(await C.disputeContract(gang, 1)).toContain('Ohne Auftragnehmer');
    expect(contracts[0]!.status).toBe('open');
  });
  it('Gesamtprüfung 13.12.2026: Ablauf und gleichzeitiges Zurückgeben → Erstattung statt Streitfall ohne Auftragnehmer', async () => {
    await create(1, 1000);
    await call('laptop_contracts_accept', 2, 1);
    contracts[0]!.expires_at = new Date(Date.now() - 1000);
    await Promise.all([C.expireContracts(), C.withdrawContract(civ, 1)]);
    expect(activeCount(1)).toBe(0);
    expect(contracts[0]!.status).not.toBe('disputed');
    await C.expireContracts(); // war der Auftrag gerade gesperrt: nächster Takt
    expect(contracts[0]).toMatchObject({ status: 'expired', escrow: 0 });
  });
  it('Streitfall melden, Team entscheidet per Befehl (mit Admin-Log), Nicht-Team ignoriert', async () => {
    await create(1, 1000);
    await call('laptop_contracts_accept', 2, 1);
    await call('laptop_contracts_dispute', 2, 1);
    expect(contracts[0]!.status).toBe('disputed');
    await team(civ, '/auftrag 1 auszahlen weil ich will');
    expect(civ.moneyBank).toBe(5000);
    await team(admin, '/auftrag 1');
    expect(texts(5).at(-1)).toContain('Echt Name100');
    await team(admin, '/auftrag 1 erstatten');
    expect(texts(5).at(-1)).toContain('Grund');
    await team(admin, '/auftrag 1 erstatten Auftrag nicht erfüllbar');
    expect(gang.moneyBank).toBe(5000);
    expect(contracts[0]).toMatchObject({ status: 'refunded', escrow: 0, closed_by: 50, close_reason: 'Auftrag nicht erfüllbar' });
    expect(texts(2).some((t) => t.includes('vom Team beendet'))).toBe(true);
    expect(ach.calls).toEqual([]); // Erfolge (ACH): Team-Erstattung zählt nicht
    await team(admin, '/auftrag 1 auszahlen doch nicht');
    expect(civ.moneyBank).toBe(5000);
  });
  it('Melden: einmal je Charakter, Team wird benachrichtigt', async () => {
    await create(1, 1000);
    await call('laptop_contracts_report', 3, 1, 'Regelverstoß im Text');
    expect(reports).toHaveLength(1);
    expect(texts(5).some((t) => t.startsWith('Meldung zu Auftrag #1'))).toBe(true);
    await call('laptop_contracts_report', 3, 1, 'nochmal');
    expect(texts(3).at(-1)).toBe('Du hast diesen Auftrag bereits gemeldet.');
    await team(admin, '/auftrag 1 entfernen Regelverstoß');
    expect(contracts[0]!.status).toBe('removed');
    expect(reports[0]!.handled_at).not.toBeNull();
    expect(gang.moneyBank).toBe(5000);
  });
  it('Nachrichten nur für Beteiligte, Detail zeigt nur Pseudonyme', async () => {
    await create(1, 1000);
    await call('laptop_contracts_message', 3, 1, 'Hallo');
    expect(messages).toHaveLength(0);
    await call('laptop_contracts_accept', 2, 1);
    await call('laptop_contracts_message', 2, 1, 'Bin dran');
    await call('laptop_contracts_message', 1, 1, 'Super');
    expect(messages).toHaveLength(2);
    expect(texts(1).some((t) => t.startsWith('Neue Nachricht von'))).toBe(true);
    await call('laptop_contracts_detail', 1, 1);
    const d = lastDetail(1)!;
    expect(d.role).toBe('poster');
    expect(d.messages.map((m) => m.text)).toEqual(['Bin dran', 'Super']);
    expect(JSON.stringify(d)).not.toMatch(/Carlo|Gina/);
    await call('laptop_contracts_detail', 3, 1);
    expect(lastDetail(3)!.messages).toEqual([]);
  });
});
