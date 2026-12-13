import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * Support-Ticketsystem (12.12.2026): /support → gespeichertes Ticket, Team-App (Liste, Verlauf, Übernehmen/Abgeben,
 * Status, Antwort, interne Notiz), /ticket für Spieler, Verknüpfung mit der Live-Liste. Die Datenbank ist im Speicher
 * nachgebildet (nur die hier benutzten Abfragen) – ersetzt keinen Test gegen MariaDB bzw. ingame.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const hooks: string[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => (n === 'islandv_webhook_support' ? 'https://hook.invalid/support' : fb),
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetPlayerPing: () => 30,
  Player: () => ({ state: { set: () => undefined } }),
  fetch: async (url: string) => {
    hooks.push(url);
    return { ok: true, status: 204 };
  },
  source: 0,
});

/* ---------- Datenbank im Speicher ---------- */
let tickets: Row[] = [];
let messages: Row[] = [];
const executed: string[] = [];
let failInsert = false;
const now = () => '2026-12-12 20:00:00';
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `support_ticket_messages`')) {
      const [id, limit] = params as [number, number];
      let rows = messages.filter((m) => m.ticket_id === id);
      if (sql.includes("`kind` <> 'internal'")) rows = rows.filter((m) => m.kind !== 'internal');
      return rows.sort((a, b) => Number(b.id) - Number(a.id)).slice(0, limit) as T[];
    }
    if (sql.includes('FROM `support_tickets`')) {
      if (sql.includes('WHERE `id` = ? LIMIT 1')) return tickets.filter((t) => t.id === params[0]) as T[];
      if (sql.includes("`account_id` = ? AND `status` <> 'done'"))
        return tickets.filter((t) => t.account_id === params[0] && t.status !== 'done').sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 1) as T[];
      if (sql.includes('WHERE `account_id` = ?')) return tickets.filter((t) => t.account_id === params[0]).sort((a, b) => Number(b.id) - Number(a.id)) as T[];
      let rows = [...tickets];
      let i = 0;
      if (sql.includes("`status` IN ('open', 'in_progress')")) rows = rows.filter((t) => t.status !== 'done');
      else if (sql.includes('`status` = ?')) rows = rows.filter((t) => t.status === params[i++]);
      if (sql.includes('LIKE')) {
        const id = params[i] as number;
        const like = String(params[i + 1]).replaceAll('%', '').toLowerCase();
        rows = rows.filter((t) => t.id === id || String(t.character_name).toLowerCase().includes(like) || String(t.text).toLowerCase().includes(like));
      }
      return rows as T[];
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push(sql);
    if (sql.startsWith('INSERT INTO `support_tickets`')) {
      if (failInsert) throw new Error('DB weg');
      const id = tickets.length + 1;
      const [account_id, character_id, account_name, character_name, text, nearby, pos_x, pos_y, pos_z, status] = params;
      tickets.push({ id, account_id, character_id, account_name, character_name, text, nearby, pos_x, pos_y, pos_z, status, assignee_account_id: null, assignee_name: null, created_at: now(), updated_at: now(), closed_at: null });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('INSERT INTO `support_ticket_messages`')) {
      const [ticket_id, kind, author_account_id, author_name, text] = params;
      messages.push({ id: messages.length + 1, ticket_id, kind, author_account_id, author_name, text, created_at: now() });
      return { affectedRows: 1, insertId: messages.length };
    }
    if (sql.startsWith('UPDATE `support_tickets` SET `assignee_account_id` = ?')) {
      const [acc, name, id, expected] = params as [number, string, number, number | undefined];
      const t = tickets.find((x) => x.id === id && x.status !== 'done' && (expected === undefined || x.assignee_account_id === null || x.assignee_account_id === expected));
      if (!t) return { affectedRows: 0, insertId: 0 };
      Object.assign(t, { assignee_account_id: acc, assignee_name: name, status: t.status === 'open' ? 'in_progress' : t.status });
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `support_tickets` SET `assignee_account_id` = NULL')) {
      const [id, expected] = params as [number, number | undefined];
      const t = tickets.find((x) => x.id === id && x.status !== 'done' && x.assignee_account_id !== null && (expected === undefined || x.assignee_account_id === expected));
      if (!t) return { affectedRows: 0, insertId: 0 };
      Object.assign(t, { assignee_account_id: null, assignee_name: null, status: t.status === 'in_progress' ? 'open' : t.status });
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `support_tickets` SET `status` = ?')) {
      const [status, , id, , actor] = params as [string, string, number, string, number | undefined];
      const guarded = sql.includes('(`assignee_account_id` IS NULL OR `assignee_account_id` = ?)');
      const t = tickets.find((x) => x.id === id && x.status !== status && (!guarded || x.assignee_account_id === null || x.assignee_account_id === actor));
      if (!t) return { affectedRows: 0, insertId: 0 };
      Object.assign(t, { status, closed_at: status === 'done' ? now() : null });
      if (sql.includes('`assignee_account_id` = NULL')) Object.assign(t, { assignee_account_id: null, assignee_name: null });
      return { affectedRows: 1, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 0 };
  },
};
(fakeDb as unknown as { transaction: unknown }).transaction = async (fn: (q: Queryable) => Promise<unknown>) => fn(fakeDb);

type Ch = import('../src/server/character/character').Character;
let admin: Ch; // src 1, Teamlevel 4
let user: Ch; // src 2, Spieler
let mod: Ch; // src 3, Teamlevel 5 (Override)
let other: Ch; // src 4, Spieler
let sup3: Ch; // src 5, Teamlevel 3
let S: typeof import('../src/server/admin/support');
let T: typeof import('../src/server/laptop/tickets');
let reg: typeof import('../src/server/chat/registry');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const say = async (c: Ch, message: string) => {
  const words = message.split(' ');
  await reg.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};
const lastData = (src: number, window: string) => {
  const e = to(src, 'laptop_support_setData').filter((x) => x.args[0] === window).at(-1);
  return e ? (JSON.parse(String(e.args[1])) as Record<string, unknown>) : undefined;
};
const action = (src: number, id: number, a: string, value = '') => call('laptop_support_ticket_action', src, id, a, value);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  S = await import('../src/server/admin/support');
  T = await import('../src/server/laptop/tickets');
  reg = await import('../src/server/chat/registry');
  (await import('../src/server/laptop/core')).registerLaptopCore(); // registriert Tickets + Marktplatz
  (await import('../src/server/laptop/support')).registerLaptopSupport();
  (await import('../src/server/chat/commands-player')).registerPlayerCommands();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, acc: string, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = acc;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  admin = mk(1, 'Ada', 'AdaAcc', 4);
  user = mk(2, 'Udo', 'UdoAcc', 0);
  mod = mk(3, 'Max', 'MaxAcc', 5);
  other = mk(4, 'Olga', 'OlgaAcc', 0);
  sup3 = mk(5, 'Sam', 'SamAcc', 3);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  hooks.length = 0;
  tickets = [];
  messages = [];
  failInsert = false;
  S.supportCalls.clear();
  T.clearTicketCooldowns();
  for (const c of [admin, user, mod, other, sup3]) {
    c.supportChat = false;
    c.supportAccountName = '';
    c.aduty = false;
    c.toggleChat = true;
  }
  coords.set(2, [10, 20, 30]);
});

describe('/support legt Tickets an', () => {
  it('speichert Ticket + erste Nachricht, Live-Eintrag mit Ticket-ID, Team-Hinweis und Webhook', async () => {
    await say(user, '/support Ich stecke im Haus fest');
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ account_id: 20, character_id: 200, character_name: 'Udo Test', text: 'Ich stecke im Haus fest', status: 'open', pos_x: 10, pos_y: 20, pos_z: 30 });
    expect(messages).toEqual([expect.objectContaining({ ticket_id: 1, kind: 'player', text: 'Ich stecke im Haus fest' })]);
    expect([...S.supportCalls.values()][0]).toMatchObject({ ticketId: 1, accname: 'UdoAcc' });
    expect(texts(1)).toContain('Neue Supportanfrage (#1)'); // Teamlevel 4
    expect(texts(3)).toContain('Neue Supportanfrage (#1)');
    expect(texts(5)).not.toContain('Neue Supportanfrage (#1)'); // Level 3: wie Bestand kein Hinweis
    expect(texts(2).some((t) => t.includes('Ticket #1 erstellt'))).toBe(true);
    expect(hooks).toEqual(['https://hook.invalid/support']);
  });

  it('leerer Text wird abgelehnt, Spam-Schutz 30 s', async () => {
    await say(user, '/support   ');
    expect(tickets).toHaveLength(0);
    expect(texts(2).some((t) => t.startsWith('Verwendung: /support'))).toBe(true);
    await say(user, '/support Hilfe');
    await say(user, '/support Nochmal');
    expect(messages).toHaveLength(1);
    expect(texts(2).some((t) => t.includes('Bitte warte noch'))).toBe(true);
  });

  it('weitere Anfrage hängt sich an das offene Ticket an (kein zweites Ticket)', async () => {
    await say(user, '/support Erste');
    T.clearTicketCooldowns();
    await say(user, '/support Zweite');
    expect(tickets).toHaveLength(1);
    expect(messages.map((m) => m.text)).toEqual(['Erste', 'Zweite']);
    expect(S.supportCalls.size).toBe(1);
  });

  it('ohne Datenbank: Live-Liste wie bisher, keine Ticket-ID', async () => {
    failInsert = true;
    await say(user, '/support Hilfe');
    expect([...S.supportCalls.values()][0]!.ticketId).toBeUndefined();
    expect(texts(2)).toContain('Nachricht gesendet!');
    // Team bekommt den Text (es gibt kein Ticket, nur die Live-Anfrage)
    expect(texts(1)).toContain('Neue Supportanfrage (ohne Ticket) von Udo Test: Hilfe');
  });

  it('Live-Anfragen ohne Ticket: in der Liste markiert, beim Verlassen entfernt', async () => {
    failInsert = true;
    await say(user, '/support Hilfe');
    await call('laptop_support_supporthomeActive', 1);
    const list = to(1, 'laptop_support_setData').filter((e) => e.args[0] === 'ticket').at(-1)!;
    expect((JSON.parse(String(list.args[1])) as { ticketId?: number }[])[0]!.ticketId).toBeUndefined();
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.playerLeaving.run(other.player); // fremder Spieler: bleibt
    expect(S.supportCalls.size).toBe(1);
    await hooks.playerLeaving.run(user.player);
    expect(S.supportCalls.size).toBe(0);
  });

  it('Live-Einträge mit Ticket tragen die Ticket-ID in der Liste und bleiben beim Verlassen', async () => {
    await say(user, '/support Hilfe');
    await call('laptop_support_supporthomeActive', 1);
    const list = to(1, 'laptop_support_setData').filter((e) => e.args[0] === 'ticket').at(-1)!;
    expect(JSON.parse(String(list.args[1]))).toEqual([expect.objectContaining({ ticketId: 1 })]);
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.playerLeaving.run(user.player);
    expect(S.supportCalls.size).toBe(1);
  });
});

describe('Team-App', () => {
  beforeEach(async () => {
    await say(user, '/support Auto weg');
    emitted.length = 0;
  });

  it('nur mit Recht support.use: Liste und Details', async () => {
    await call('laptop_support_supportticketsActive', 2);
    await call('laptop_support_ticket_open', 2, 1);
    await action(2, 1, 'claim');
    expect(to(2, 'laptop_support_setData')).toHaveLength(0);
    expect(tickets[0]!.assignee_account_id).toBeNull();

    await call('laptop_support_supportticketsActive', 1, 'active', '');
    const list = lastData(1, 'tickets')!;
    expect(list).toMatchObject({ me: 10, filter: 'active', canNotes: true, canOverride: false });
    expect(list.tickets).toEqual([expect.objectContaining({ id: 1, status: 'open', statusLabel: 'offen', characterName: 'Udo Test', online: true })]);
    await call('laptop_support_supportticketsActive', 1, 'done', '');
    expect(lastData(1, 'tickets')!.tickets).toEqual([]);
    await call('laptop_support_supportticketsActive', 1, 'quatsch', '');
    expect(lastData(1, 'tickets')!.filter).toBe('active');
  });

  it('übernehmen → in Bearbeitung, Spieler informiert; fremdes Ticket nur mit Override', async () => {
    await action(1, 1, 'claim');
    expect(tickets[0]).toMatchObject({ status: 'in_progress', assignee_account_id: 10, assignee_name: 'Ada Test' });
    expect(texts(2)).toContain('Deine Supportanfrage wird jetzt von Ada Test bearbeitet.');
    expect(lastData(1, 'ticketDetail')).toMatchObject({ ticket: { id: 1, statusLabel: 'in Bearbeitung' } });

    await action(5, 1, 'claim'); // Level 3 ohne Override
    expect(texts(5)).toContain('Das Ticket bearbeitet bereits Ada Test.');
    await action(5, 1, 'status', 'done');
    expect(tickets[0]!.status).toBe('in_progress');

    await action(3, 1, 'claim'); // Level 5 mit Override
    expect(tickets[0]).toMatchObject({ assignee_account_id: 30 });
    expect(texts(1)).toContain('Max Test hat dein Ticket #1 übernommen.');
    expect(executed.some((s) => s.includes('log_admin'))).toBe(true);
  });

  it('abgeben → wieder offen; nur Bearbeiter (oder Override)', async () => {
    await action(1, 1, 'claim');
    await action(5, 1, 'release');
    expect(tickets[0]!.assignee_account_id).toBe(10);
    await action(1, 1, 'release');
    expect(tickets[0]).toMatchObject({ status: 'open', assignee_account_id: null });
    expect(texts(2).some((t) => t.includes('wieder offen'))).toBe(true);
  });

  it('Antwort übernimmt freies Ticket und benachrichtigt den Spieler; Notiz bleibt intern', async () => {
    await action(1, 1, 'reply', 'Bin gleich da');
    expect(tickets[0]).toMatchObject({ assignee_account_id: 10, status: 'in_progress' });
    expect(texts(2)).toContain('Ada Test: Bin gleich da');
    await action(5, 1, 'note', 'Spieler war schon öfter auffällig');
    expect(messages.filter((m) => m.kind === 'internal')).toHaveLength(1);
    expect(texts(1)).toContain('Sam Test hat eine interne Notiz zu Ticket #1 geschrieben.');
    const detail = lastData(5, 'ticketDetail')!;
    expect((detail.messages as { kind: string }[]).map((m) => m.kind)).toEqual(['player', 'system', 'support', 'internal']);

    // Spieler sieht keine Notiz
    emitted.length = 0;
    await say(user, '/ticket 1');
    expect(texts(2).some((t) => t.includes('auffällig'))).toBe(false);
    expect(texts(2).some((t) => t.includes('Bin gleich da'))).toBe(true);
  });

  it('Status erledigt: Spieler informiert, Live-Eintrag weg, keine Antworten mehr; wieder öffnen', async () => {
    await action(1, 1, 'status', 'done');
    expect(tickets[0]).toMatchObject({ status: 'done', closed_at: now() });
    expect(S.supportCalls.size).toBe(0);
    expect(texts(2).some((t) => t.includes('als erledigt geschlossen'))).toBe(true);
    await action(1, 1, 'reply', 'noch was');
    expect(texts(1)).toContain('Das Ticket ist erledigt – zuerst wieder öffnen.');
    await action(1, 1, 'status', 'open');
    expect(tickets[0]!.status).toBe('open');
    await action(1, 1, 'status', 'in_progress'); // frei → übernimmt
    expect(tickets[0]).toMatchObject({ status: 'in_progress', assignee_account_id: 10 });
  });

  it('Teleport nur im Admindienst, Chat nur wenn online', async () => {
    coords.set(1, [0, 0, 0]);
    await action(1, 1, 'teleport');
    expect(coords.get(1)).toEqual([0, 0, 0]);
    admin.aduty = true;
    await action(1, 1, 'teleport');
    expect(coords.get(1)).toEqual([10, 20, 30]);
    await action(1, 1, 'chat');
    expect(admin.supportChat && user.supportChat).toBe(true);
    expect(admin.supportAccountName).toBe('UdoAcc');
  });

  it('Live-Liste (Annehmen/Beenden) schreibt ins Ticket mit', async () => {
    const live = [...S.supportCalls.values()][0]!;
    await call('laptop_support_acceptTicket', 1, live.id);
    expect(tickets[0]).toMatchObject({ status: 'in_progress', assignee_account_id: 10 });
    await call('laptop_support_removeTicket', 1, live.id);
    expect(tickets[0]!.status).toBe('done');
    expect(messages.filter((m) => m.kind === 'system').map((m) => m.text)).toEqual(['Ada Test hat das Ticket übernommen.', 'Ada Test hat den Status auf „erledigt“ gesetzt.']);
    expect(S.supportCalls.size).toBe(0);
  });

  it('Live-Liste: fremdes Ticket schließen/übernehmen nur mit Override (Admin-Log), keine Meldung bei gescheiterter Übernahme', async () => {
    const live = [...S.supportCalls.values()][0]!;
    await action(1, 1, 'claim'); // Ada bearbeitet
    emitted.length = 0;
    executed.length = 0;
    await call('laptop_support_acceptTicket', 5, live.id); // Sam (Level 3) ohne Override
    expect(tickets[0]!.assignee_account_id).toBe(10);
    expect(texts(2)).not.toContain('Deine Supportanfrage wird bearbeitet!');
    expect(texts(2).some((t) => t.includes('Sam Test'))).toBe(false);
    expect(texts(5)).toContain('Das Ticket bearbeitet bereits Ada Test.');
    await call('laptop_support_removeTicket', 5, live.id);
    expect(tickets[0]!.status).toBe('in_progress');
    expect(S.supportCalls.has(live.id)).toBe(true);
    expect(executed.some((s) => s.includes('log_admin'))).toBe(false);

    await call('laptop_support_removeTicket', 3, live.id); // Max (Level 5) mit Override
    expect(tickets[0]!.status).toBe('done');
    expect(S.supportCalls.has(live.id)).toBe(false);
    expect(executed.some((s) => s.includes('log_admin'))).toBe(true);
  });

  it('Live-Liste ohne Ticket: gleiche Regel über den Bearbeiter des Live-Eintrags', async () => {
    S.supportCalls.clear();
    const live = S.addSupportCall('UdoAcc', 'Udo Test', 'ohne DB', 1, 2, 3);
    await call('laptop_support_acceptTicket', 1, live.id);
    expect(live).toMatchObject({ worker: 'Ada Test', workerAccountId: 10, text: 'Bearbeiter: Ada Test - ohne DB' });
    emitted.length = 0;
    executed.length = 0;
    await call('laptop_support_acceptTicket', 5, live.id);
    await call('laptop_support_removeTicket', 5, live.id);
    expect(live.workerAccountId).toBe(10);
    expect(S.supportCalls.has(live.id)).toBe(true);
    expect(texts(2)).toEqual([]);
    await call('laptop_support_acceptTicket', 3, live.id); // Override: übernimmt, Präfix ersetzt, Log
    expect(live).toMatchObject({ worker: 'Max Test', workerAccountId: 30, text: 'Bearbeiter: Max Test - ohne DB' });
    expect(executed.some((s) => s.includes('log_admin'))).toBe(true);
    await call('laptop_support_removeTicket', 3, live.id);
    expect(S.supportCalls.has(live.id)).toBe(false);
    expect(texts(2)).toContain('Dein Ticket wurde geschlossen');
  });

  it('Chat überschreibt keinen laufenden Chat des Teammitglieds', async () => {
    admin.supportChat = true;
    admin.supportAccountName = 'OlgaAcc';
    await action(1, 1, 'chat');
    expect(user.supportChat).toBe(false);
    expect(admin.supportAccountName).toBe('OlgaAcc');
    expect(texts(1)).toContain('Es wurde bereits ein Chat gestartet!');
  });

  it('Status: Bearbeiter-Bedingung im UPDATE (Race) und „offen“ löst die Zuweisung', async () => {
    const store = await import('../src/server/laptop/ticket-store');
    tickets[0]!.assignee_account_id = 30; // inzwischen von Max übernommen
    expect(await store.setTicketStatus(1, 'done', 10)).toBe(false);
    expect(tickets[0]!.status).toBe('open');
    expect(await store.setTicketStatus(1, 'in_progress', null)).toBe(true); // Override ohne Bedingung
    expect(await store.setTicketStatus(1, 'open', 30)).toBe(true);
    expect(tickets[0]).toMatchObject({ status: 'open', assignee_account_id: null, assignee_name: null });

    await action(1, 1, 'claim');
    await action(1, 1, 'status', 'open');
    expect(tickets[0]).toMatchObject({ status: 'open', assignee_account_id: null });
    await action(5, 1, 'claim'); // nicht mehr blockiert
    expect(tickets[0]!.assignee_account_id).toBe(50);
  });

  it('unbekannte Aktion/Ticket', async () => {
    await action(1, 1, 'hack');
    await action(1, 99, 'claim');
    expect(texts(1)).toEqual(expect.arrayContaining(['Unbekannte Aktion', 'Ticket #99 nicht gefunden']));
  });
});

describe('/ticket (Spieler)', () => {
  beforeEach(async () => {
    await say(user, '/support Hilfe bitte');
    emitted.length = 0;
  });

  it('Rückantwort an eigenes Ticket, Bearbeiter wird informiert', async () => {
    await action(1, 1, 'claim');
    emitted.length = 0;
    await say(user, '/ticket 1 Danke, bin am Würfelpark');
    expect(messages.at(-1)).toMatchObject({ kind: 'player', text: 'Danke, bin am Würfelpark' });
    expect(texts(1)).toContain('Neue Nachricht zu Ticket #1 von Udo Test');
    expect(texts(3)).not.toContain('Neue Nachricht zu Ticket #1 von Udo Test'); // nur Bearbeiter
  });

  it('fremdes Ticket wie nicht vorhanden, erledigtes abgelehnt, Spam-Schutz', async () => {
    await say(other, '/ticket 1 hallo');
    expect(texts(4)).toContain('Ticket #1 nicht gefunden.');
    await say(user, '/ticket 1 eins');
    await say(user, '/ticket 1 zwei');
    expect(texts(2).some((t) => t.includes('Bitte warte noch'))).toBe(true);
    await action(1, 1, 'status', 'done');
    T.clearTicketCooldowns();
    await say(user, '/ticket 1 drei');
    expect(texts(2).some((t) => t.includes('Das Ticket ist erledigt'))).toBe(true);
    expect(messages.filter((m) => m.kind === 'player').map((m) => m.text)).toEqual(['Hilfe bitte', 'eins']);
  });

  it('/ticket ohne Argumente listet eigene Tickets', async () => {
    await say(user, '/ticket');
    expect(texts(2).some((t) => t.startsWith('offen · Hilfe bitte'))).toBe(true);
    await say(other, '/ticket');
    expect(texts(4)).toContain('Du hast keine Tickets. Neue Anfrage: /support [Text]');
  });
});

describe('Hilfsfunktionen', () => {
  it('cleanText entfernt Steuerzeichen, fasst Leerraum zusammen und kürzt', async () => {
    const { cleanText, escapeLike } = await import('../src/shared/validation');
    expect(cleanText('  a\u0000b\n\nc​ d  ', 100)).toBe('a b c d');
    expect(cleanText('x'.repeat(10), 4)).toBe('xxxx');
    expect(cleanText(42, 10)).toBe('');
    expect(escapeLike('50%_a\\b')).toBe('50\\%\\_a\\\\b');
  });
});
