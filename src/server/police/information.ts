import type { Queryable } from '../core/db';
import { defineSetting } from '../core/server-settings';

/**
 * Polizeiliche Zusatzdaten eines Charakters (Handler/Characters/CharacterPoliceInformation.cs,
 * Tabelle character_lspd_information). Haus/Zugehörigkeit/Notiz pflegt später der LSPD-Laptop (PLY-11).
 */
const FP_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** 13.12.2026: Gültigkeit des Fingerabdruck-Codes als Einstellung (Standard 7 Tage, gilt für neu erzeugte Codes) */
const S_FP_DAYS = defineSetting({ key: 'police.fingerprintDays', label: 'Fingerabdruck-Code: Gültigkeit (Tage)', category: 'Polizei', hint: 'gilt für neu erzeugte Codes', type: 'int', default: 7, min: 1, max: 365 });

export class PoliceInformation {
  house = '';
  belong = '';
  note = '';
  /** 8 Zeichen, 7 Tage gültig */
  fingerprint: string | null = null;
  fingerprintExpiresAt: Date | null = null;

  async load(q: Queryable, characterId: number): Promise<void> {
    const rows = await q.query('SELECT `house`, `belong`, `note`, `fingerprint`, `fingerprint_expires_at` FROM `character_lspd_information` WHERE `character_id` = ?', [characterId]);
    const r = rows[0];
    if (!r) return;
    this.house = String(r.house ?? '');
    this.belong = String(r.belong ?? '');
    this.note = String(r.note ?? '');
    this.fingerprint = r.fingerprint != null ? String(r.fingerprint) : null;
    this.fingerprintExpiresAt = r.fingerprint_expires_at != null ? new Date(r.fingerprint_expires_at as string | Date) : null;
  }

  /** Gültiger Fingerabdruck oder null */
  validFingerprint(now = new Date()): string | null {
    return this.fingerprint && this.fingerprintExpiresAt && this.fingerprintExpiresAt > now ? this.fingerprint : null;
  }

  /** save(): abgelaufene Fingerabdrücke werden dabei geleert (Bestand) */
  async save(q: Queryable, characterId: number, now = new Date()): Promise<void> {
    if (this.fingerprintExpiresAt && this.fingerprintExpiresAt <= now) {
      this.fingerprint = null;
      this.fingerprintExpiresAt = null;
    }
    await q.execute(
      'INSERT INTO `character_lspd_information` (`character_id`, `house`, `belong`, `note`, `fingerprint`, `fingerprint_expires_at`) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `house` = VALUES(`house`), `belong` = VALUES(`belong`), `note` = VALUES(`note`), `fingerprint` = VALUES(`fingerprint`), `fingerprint_expires_at` = VALUES(`fingerprint_expires_at`)',
      [characterId, this.house, this.belong, this.note, this.fingerprint, this.fingerprintExpiresAt],
    );
  }

  /** GenerateAndSetFingerprint */
  async generateFingerprint(q: Queryable, characterId: number, random: () => number = Math.random, now = new Date()): Promise<string> {
    let fp = '';
    for (let i = 0; i < 8; i++) fp += FP_CHARS[Math.floor(random() * FP_CHARS.length)];
    this.fingerprint = fp;
    this.fingerprintExpiresAt = new Date(now.getTime() + S_FP_DAYS.get() * 24 * 60 * 60 * 1000);
    await this.save(q, characterId, now);
    return fp;
  }
}
