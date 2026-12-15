import { beforeEach, describe, expect, it } from 'vitest';
import { buildToolCommand, clearSettingTools, defineSettingTool, toolsByCategory } from '../src/server/admin/settings-tools';

/** SETTOOLS 15.12.2026: Verwaltungs-Werkzeuge in /settings bauen den Admin-Befehl serverseitig und prüfen jeden Wert. */
beforeEach(() => {
  clearSettingTools();
  defineSettingTool({
    key: 't.sites',
    category: 'Absturz',
    label: 'Orte',
    actions: () => [
      {
        id: 'add',
        label: 'Hinzufügen',
        command: '/absturzadmin ort add {kind} {name}',
        fields: [
          { name: 'kind', label: 'Art', type: 'choice', choices: [['maz', 'MAZ'], ['heli', 'Heli']] },
          { name: 'name', label: 'Name', type: 'text' },
        ],
      },
      { id: 'zone', label: 'Zone', command: '/x zone add {r}', fields: [{ name: 'r', label: 'Radius', type: 'int', min: 50, max: 100 }] },
    ],
    rows: () => [{ label: '1: A', actions: [{ id: 'remove:1', label: 'Entfernen', command: '/absturzadmin ort remove 1', confirm: 'Sicher?', danger: true }] }],
  });
});

describe('SETTOOLS', () => {
  it('baut Befehle aus Aktion und geprüften Werten', () => {
    expect(buildToolCommand('t.sites', 'add', { kind: 'heli', name: '  Mount  Chiliad ' })).toEqual({ command: '/absturzadmin ort add heli Mount Chiliad' });
    expect(buildToolCommand('t.sites', 'remove:1', {})).toEqual({ command: '/absturzadmin ort remove 1' });
    expect(buildToolCommand('t.sites', 'zone', { r: '75' })).toEqual({ command: '/x zone add 75' });
  });

  it('lehnt ungültige Werte, fremde Aktionen und Befehls-Einschleusung ab', () => {
    expect(buildToolCommand('t.sites', 'add', { kind: 'both', name: 'A' })).toHaveProperty('error');
    expect(buildToolCommand('t.sites', 'add', { kind: 'maz', name: '' })).toHaveProperty('error');
    expect(buildToolCommand('t.sites', 'add', { kind: 'maz', name: 'x <b>' })).toHaveProperty('error');
    expect(buildToolCommand('t.sites', 'add', { kind: 'maz', name: '{kind}' })).toHaveProperty('error');
    expect(buildToolCommand('t.sites', 'zone', { r: '20' })).toHaveProperty('error');
    expect(buildToolCommand('t.sites', 'zone', { r: '60.5' })).toHaveProperty('error');
    expect(buildToolCommand('t.sites', 'remove:2', {})).toHaveProperty('error');
    expect(buildToolCommand('nope', 'add', {})).toHaveProperty('error');
  });

  it('Panel-Daten enthalten keine Befehlsvorlagen', () => {
    const json = JSON.stringify([...toolsByCategory()]);
    expect(json).toContain('Entfernen');
    expect(json).not.toContain('/absturzadmin');
  });
});
