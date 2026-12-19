import { logAdmin } from '../admin/log';
import { rpLabel } from '../character/lookup';
import { command, tryInt } from '../chat/registry';
import { db } from '../core/db';
import { notify } from '../core/notify';
import { can, defineRights } from '../core/rights';
import { jumpPointList, type JumpPoint } from './places';
import { vehicleOf } from './vehicle-jump';

/**
 * JUMPVEH 19.12.2026: /jumppoint – Jumppoints für Fahrzeuge freigeben (`jumppoint.vehicle`, V127) und die
 * Ankunftsrichtung je Ende setzen; JUMPBREAK: Werkzeug und Dauer zum Aufbrechen. Wirkt sofort, ohne Neustart.
 */
const R = defineRights('Jumppoints', {
  manage: { key: 'places.jumppoint', label: '/jumppoint – Jumppoints für Fahrzeuge freigeben, Ankunftsrichtung und Aufbrechen einstellen', minRank: 6 },
});

const TOOLS: Readonly<Record<string, number>> = { dietrich: 65, schweissbrenner: 66, 'schweißbrenner': 66, aus: 0 };
const MAX_BREAK_SECONDS = 1800;
const NEAR_RANGE = 30;
const HEADING_RANGE = 10;
const USAGE = '/jumppoint nah | fahrzeug <ID> an|aus | richtung <ID> [aus] | aufbrechen <ID> dietrich|schweissbrenner|aus [Sekunden] | liste';

const describeJump = (j: JumpPoint) => `${j.id}${j.description ? ` „${j.description}“` : ''}${j.vehicle ? ' [Fahrzeug]' : ''}${j.breakItem === 0 ? ' [nicht aufbrechbar]' : ''}${j.elevator !== null ? ` [Aufzug ${j.elevator}]` : ''}`;

export function registerJumppointAdmin(): void {
  command('/jumppoint', async ({ p, c, check }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', 'Jumppoint', t, 15);
    const [, action = '', idText, value = ''] = check;
    const list = jumpPointList();
    if (action === 'nah') {
      const near = list.filter((j) => p.distanceTo(j.a) <= NEAR_RANGE || p.distanceTo(j.b) <= NEAR_RANGE);
      return say(true, near.length ? near.map(describeJump).join(' · ') : `Keine Jumppoints im Umkreis von ${NEAR_RANGE} m.`);
    }
    if (action === 'liste') {
      const veh = list.filter((j) => j.vehicle);
      return say(true, veh.length ? `Mit Fahrzeug nutzbar: ${veh.map(describeJump).join(' · ')}` : 'Noch kein Jumppoint ist für Fahrzeuge freigegeben.');
    }
    if (action !== 'fahrzeug' && action !== 'richtung' && action !== 'aufbrechen') return say(false, USAGE);
    const id = tryInt(idText);
    const j = list.find((x) => x.id === id);
    if (!j) return say(false, 'Diesen Jumppoint gibt es nicht (IDs zeigt /jumppoint nah).');
    try {
      if (action === 'fahrzeug') {
        if (value !== 'an' && value !== 'aus') return say(false, '/jumppoint fahrzeug <ID> an|aus');
        const on = value === 'an';
        await db().execute('UPDATE `jumppoint` SET `vehicle` = ? WHERE `id` = ?', [on ? 1 : 0, j.id]);
        j.vehicle = on;
        logAdmin(p, 'Jumppoint', `${rpLabel(c)} hat Jumppoint ${j.id} für Fahrzeuge ${on ? 'freigegeben' : 'gesperrt'}`);
        return say(true, on ? `Jumppoint ${j.id} ist jetzt mit Fahrzeug nutzbar.` : `Jumppoint ${j.id} geht wieder nur zu Fuß.`);
      }
      if (action === 'aufbrechen') {
        const item = TOOLS[value];
        const seconds = check[4] === undefined ? j.breakSeconds : tryInt(check[4]);
        if (item === undefined || seconds === null || seconds < 1 || seconds > MAX_BREAK_SECONDS) return say(false, `/jumppoint aufbrechen <ID> dietrich|schweissbrenner|aus [1–${MAX_BREAK_SECONDS} Sekunden]`);
        await db().execute('UPDATE `jumppoint` SET `break_item` = ?, `break_seconds` = ? WHERE `id` = ?', [item, seconds, j.id]);
        j.breakItem = item;
        j.breakSeconds = seconds;
        logAdmin(p, 'Jumppoint', `${rpLabel(c)} hat Jumppoint ${j.id} auf Aufbrechen „${value}“ (${seconds} s) gestellt`);
        return say(true, item === 0 ? `Jumppoint ${j.id} lässt sich nicht mehr aufbrechen.` : `Jumppoint ${j.id}: ${item === 65 ? 'Dietrich' : 'Schweißbrenner'}, ${seconds} s.`);
      }
      // richtung: am Ende stehen, an dem Fahrzeuge ankommen, und in Ausfahrtrichtung schauen
      const [toA, toB] = [p.distanceTo(j.a), p.distanceTo(j.b)];
      if (Math.min(toA, toB) > HEADING_RANGE) return say(false, `Stell dich an ein Ende von Jumppoint ${j.id} (höchstens ${HEADING_RANGE} m) und schau in Ausfahrtrichtung.`);
      const veh = vehicleOf(p);
      const h = value === 'aus' ? null : Math.round((veh ? GetEntityHeading(veh) : p.heading) * 10) / 10;
      const atA = toA <= toB;
      await db().execute(`UPDATE \`jumppoint\` SET \`${atA ? 'vehicle_r_a' : 'vehicle_r_b'}\` = ? WHERE \`id\` = ?`, [h, j.id]);
      if (atA) j.headingA = h;
      else j.headingB = h;
      logAdmin(p, 'Jumppoint', `${rpLabel(c)} hat die Ankunftsrichtung von Jumppoint ${j.id} (Ende ${atA ? 'A' : 'B'}) ${h === null ? 'entfernt' : `auf ${h}° gesetzt`}`);
      say(true, h === null ? 'Fahrzeuge behalten hier ihre Fahrtrichtung.' : `Fahrzeuge kommen hier jetzt in deiner Blickrichtung an (${h}°).`);
    } catch (e) {
      say(false, 'Speichern fehlgeschlagen.');
      throw e;
    }
  });
}
