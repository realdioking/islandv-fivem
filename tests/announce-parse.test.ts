import { describe, expect, it } from 'vitest';
import { announceColor, parseAnnounce } from '../src/server/admin/commands/shared';

/** /announce <nachricht> [farbe] – Standard rot (Betreiberwunsch 12.12.2026) */
describe('parseAnnounce', () => {
  it('ohne Farbe: ganzer Text, rot', () => {
    expect(parseAnnounce(['Server', 'startet', 'neu'])).toEqual({ text: 'Server startet neu', colorName: 'red' });
    expect(announceColor(parseAnnounce(['Hallo']).colorName)).toBe('#773f3f');
  });
  it('Farbe als letztes Wort wird erkannt und aus dem Text genommen', () => {
    expect(parseAnnounce(['Event', 'gleich', 'blue'])).toEqual({ text: 'Event gleich', colorName: 'blue' });
    expect(parseAnnounce(['Event', 'GREEN'])).toEqual({ text: 'Event', colorName: 'green' });
  });
  it('nur ein Farbwort ist Text, kein leerer Announce', () => {
    expect(parseAnnounce(['blue'])).toEqual({ text: 'blue', colorName: 'red' });
    expect(parseAnnounce([])).toEqual({ text: '', colorName: 'red' });
  });
});
