/**
 * TZ 17.12.2026: Seiteneffekt-Modul – setzt die Zeitzone (core/timezone.ts), bevor main.ts die übrigen Module lädt.
 * Muss der erste Import in main.ts bleiben.
 */
import { applyTimezone } from './timezone';

applyTimezone();
