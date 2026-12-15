#!/usr/bin/env node
// ICONS-v2 (15.12.2026): erzeugt die eigenen, selbst gezeichneten SVG-App-Symbole für Handy und Tablet
// (ui/public/icons/v2/smartphone|laptop/<Basisname>.svg). Spezifikation: docs/specs/ICONS-v2.md.
// Die SVGs sind versioniert (.gitignore-Ausnahme); dieses Skript ist die Quelle für Änderungen am Stil/Motiv.
// Aufruf: node scripts/gen-icons-v2.mjs [Projektwurzel] [Pfad für Manifest-JSON (optional, für Vorschauseiten)]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.argv[2] ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_PHONE = path.join(ROOT, 'ui/public/icons/v2/smartphone');
const OUT_TAB = path.join(ROOT, 'ui/public/icons/v2/laptop');
fs.mkdirSync(OUT_PHONE, { recursive: true });
fs.mkdirSync(OUT_TAB, { recursive: true });

// ---------- Hilfen ----------
const f = (n) => Math.round(n * 10) / 10;
function starPts(cx, cy, R, r, n = 5, rot = -90) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const rad = ((rot + (i * 180) / n) * Math.PI) / 180;
    const rr = i % 2 === 0 ? R : r;
    pts.push(`${f(cx + rr * Math.cos(rad))},${f(cy + rr * Math.sin(rad))}`);
  }
  return pts.join(' ');
}
function gearPath(cx, cy, R, r, teeth) {
  const step = (Math.PI * 2) / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts = [
      [r, a - step * 0.5],
      [r, a - step * 0.28],
      [R, a - step * 0.18],
      [R, a + step * 0.18],
      [r, a + step * 0.28],
    ];
    for (const [rr, ang] of pts) {
      d += (d ? 'L' : 'M') + f(cx + rr * Math.cos(ang)) + ' ' + f(cy + rr * Math.sin(ang));
    }
  }
  return d + 'Z';
}
const txt = (x, y, s, size, fill, extra = '') =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="900" font-size="${size}" fill="${fill}" ${extra}>${s}</text>`;

// ---------- Rahmen Handy: abgerundetes Quadrat, diagonaler Verlauf, Glanz, Motiv mit Schatten ----------
function phone(name, title, c1, c2, motif, defs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 242 242">
<!-- ICONS-v2 (15.12.2026): Handy-App „${title}“ – eigene Gestaltung, kein fremdes Logo -->
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<radialGradient id="hl" cx="0.28" cy="0.18" r="0.85"><stop offset="0" stop-color="#fff" stop-opacity="0.32"/><stop offset="0.6" stop-color="#fff" stop-opacity="0"/></radialGradient>
<linearGradient id="gl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<filter id="sh" x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#000" flood-opacity="0.35"/></filter>
${defs}</defs>
<rect width="242" height="242" rx="54" fill="url(#bg)"/>
<rect width="242" height="242" rx="54" fill="url(#hl)"/>
<g filter="url(#sh)">
${motif}
</g>
<path d="M0 54A54 54 0 0 1 54 0H188A54 54 0 0 1 242 54V92C170 116 72 116 0 92Z" fill="url(#gl)" opacity="0.45"/>
<rect x="1.5" y="1.5" width="239" height="239" rx="52.5" fill="none" stroke="#fff" stroke-opacity="0.25" stroke-width="3"/>
</svg>
`;
}

// ---------- Rahmen Tablet: Kachel mit senkrechtem Verlauf, feiner Struktur, Innenkante, Motiv mit Schatten ----------
function tablet(name, title, c1, c2, motif, defs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 242 242">
<!-- ICONS-v2 (15.12.2026): Tablet-App „${title}“ – eigene Gestaltung, kein echtes Behördensiegel/Markenlogo -->
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<pattern id="tx" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="12" fill="#fff" fill-opacity="0.035"/></pattern>
<radialGradient id="hl" cx="0.5" cy="0.05" r="0.75"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<filter id="sh" x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#000" flood-opacity="0.45"/></filter>
${defs}</defs>
<rect width="242" height="242" rx="44" fill="url(#bg)"/>
<rect width="242" height="242" rx="44" fill="url(#tx)"/>
<rect width="242" height="242" rx="44" fill="url(#hl)"/>
<g filter="url(#sh)">
${motif}
</g>
<rect x="2" y="2" width="238" height="238" rx="42" fill="none" stroke="#fff" stroke-opacity="0.22" stroke-width="3"/>
<rect x="6" y="6" width="230" height="230" rx="38" fill="none" stroke="#000" stroke-opacity="0.25" stroke-width="2"/>
</svg>
`;
}

// Band mit Kürzel unter Fraktionsemblemen
function ribbon(text, fill, color, stroke, size = 24) {
  return `<path d="M34 176H208L196 194L208 212H34L46 194Z" fill="${fill}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>
${txt(121, 194 + size * 0.36, text, size, color, 'letter-spacing="2"')}`;
}

// Auto Seitenansicht (Grundkoordinaten ca. x 44..198, y 90..168)
function carSide(color, glass = '#bfdbfe', stripe = null, extra = '') {
  return `<path d="M44 152V138a10 10 0 0 1 8-10l32-7 19-22a12 12 0 0 1 9-4h44a12 12 0 0 1 9 4l20 22 15 3a10 10 0 0 1 8 10v18Z" fill="${color}"/>
<path d="M98 120l13-15a6 6 0 0 1 4-2h14v17Z" fill="${glass}"/><path d="M135 103h16a6 6 0 0 1 4 2l13 15h-33Z" fill="${glass}"/>
${stripe ? `<rect x="46" y="132" width="150" height="7" fill="${stripe}"/>` : ''}
<rect x="182" y="134" width="12" height="6" rx="3" fill="#fde68a"/><rect x="46" y="134" width="9" height="6" rx="3" fill="#ef4444"/>
${extra}
<circle cx="82" cy="152" r="17" fill="#111827"/><circle cx="82" cy="152" r="7" fill="#9ca3af"/>
<circle cx="166" cy="152" r="17" fill="#111827"/><circle cx="166" cy="152" r="7" fill="#9ca3af"/>`;
}
// Auto Frontansicht
function carFront(body, glass = '#93c5fd', lights = '#fde047') {
  return `<path d="M72 142L84 108a12 12 0 0 1 11-8h52a12 12 0 0 1 11 8L170 142Z" fill="${body}"/>
<path d="M88 138L95 116h52l7 22Z" fill="${glass}"/>
<rect x="62" y="172" width="22" height="22" rx="6" fill="#111827"/><rect x="158" y="172" width="22" height="22" rx="6" fill="#111827"/>
<rect x="54" y="136" width="134" height="42" rx="16" fill="${body}"/>
<circle cx="78" cy="156" r="10" fill="${lights}"/><circle cx="164" cy="156" r="10" fill="${lights}"/>
<rect x="100" y="150" width="42" height="14" rx="4" fill="#475569"/><path d="M104 155h34M104 160h34" stroke="#94a3b8" stroke-width="2"/>`;
}
const pin = (cx, tipY, h, color, dot = '#fff') => {
  const r = h * 0.36;
  const cy = tipY - h + r;
  return `<path d="M${cx} ${tipY}C${cx - r * 0.6} ${tipY - h * 0.3} ${cx - r} ${cy + r * 0.5} ${cx - r} ${cy}a${r} ${r} 0 0 1 ${2 * r} 0c0 ${r * 0.5} ${-r * 0.4} ${h * 0.4} ${-r} ${tipY - cy}Z" fill="${color}"/><circle cx="${cx}" cy="${cy}" r="${f(r * 0.42)}" fill="${dot}"/>`;
};
const gear = (cx, cy, R, fill, hole) =>
  `<path d="${gearPath(cx, cy, R, R * 0.8, 10)}" fill="${fill}"/><circle cx="${cx}" cy="${cy}" r="${f(R * 0.56)}" fill="none" stroke="#000" stroke-opacity="0.12" stroke-width="5"/><circle cx="${cx}" cy="${cy}" r="${f(R * 0.32)}" fill="${hole}"/>`;
const heart = (x, y, s, c) => `<path d="M${x} ${y + s}l-${s}-${s}a${s * 0.62} ${s * 0.62} 0 0 1 ${s}-${s * 0.95}a${s * 0.62} ${s * 0.62} 0 0 1 ${s} ${s * 0.95}Z" fill="${c}"/>`;
function feedCard(accent) {
  return `<rect x="54" y="48" width="134" height="150" rx="18" fill="#fff"/>
<circle cx="84" cy="80" r="15" fill="${accent}"/><circle cx="84" cy="76" r="5.5" fill="#fff"/><path d="M75 89a9 9 0 0 1 18 0" fill="#fff"/>
<rect x="106" y="71" width="62" height="8" rx="4" fill="#cbd5e1"/><rect x="106" y="84" width="40" height="6" rx="3" fill="#e2e8f0"/>
<rect x="68" y="104" width="106" height="52" rx="8" fill="#ffe4e6"/>
<path d="M68 156L94 128L114 144L130 132L174 156Z" fill="${accent}" opacity="0.55"/><circle cx="150" cy="118" r="7" fill="#fff"/>
${heart(84, 164, 9, accent)}<rect x="104" y="170" width="54" height="7" rx="3.5" fill="#cbd5e1"/>`;
}
function headset(c, mic) {
  return `<path d="M64 132v-12a57 57 0 0 1 114 0v12" fill="none" stroke="${c}" stroke-width="13" stroke-linecap="round"/>
<rect x="50" y="118" width="32" height="50" rx="14" fill="${c}"/><rect x="160" y="118" width="32" height="50" rx="14" fill="${c}"/>
<rect x="57" y="126" width="10" height="34" rx="5" fill="#000" opacity="0.15"/><rect x="175" y="126" width="10" height="34" rx="5" fill="#000" opacity="0.15"/>
<path d="M176 166c0 20-16 30-38 30" fill="none" stroke="${c}" stroke-width="8" stroke-linecap="round"/><rect x="114" y="186" width="30" height="16" rx="8" fill="${mic}"/>`;
}

// ---------- Handy ----------
const P = [];
P.push(['contact', 'Kontakte', '#ffb347', '#e8590c', `
<rect x="62" y="44" width="124" height="154" rx="16" fill="#fff"/>
<rect x="62" y="44" width="30" height="154" rx="14" fill="#ffedd5"/>
<rect x="184" y="62" width="12" height="26" rx="5" fill="#2563eb"/><rect x="184" y="96" width="12" height="26" rx="5" fill="#16a34a"/><rect x="184" y="130" width="12" height="26" rx="5" fill="#e11d48"/>
<g fill="#475569"><rect x="52" y="62" width="26" height="9" rx="4.5"/><rect x="52" y="94" width="26" height="9" rx="4.5"/><rect x="52" y="126" width="26" height="9" rx="4.5"/><rect x="52" y="158" width="26" height="9" rx="4.5"/></g>
<circle cx="139" cy="96" r="23" fill="#f97316"/><path d="M101 168c0-24 17-40 38-40s38 16 38 40Z" fill="#f97316"/>
<rect x="104" y="176" width="70" height="7" rx="3.5" fill="#fed7aa"/>`]);
P.push(['call', 'Anruf', '#6ee787', '#15803d', `
<g transform="rotate(-135 121 118)">
<path d="M56 112C56 90 88 78 121 78S186 90 186 112V138C186 147 180 152 171 152H148C139 152 134 146 134 137V124C134 117 128 113 121 113S108 117 108 124V137C108 146 103 152 94 152H71C62 152 56 147 56 138Z" fill="#fff"/>
<path d="M70 104C80 94 100 88 121 88" stroke="#bbf7d0" stroke-width="6" stroke-linecap="round" fill="none"/>
</g>
<g fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"><path d="M150 56a40 40 0 0 1 38 38"/><path d="M148 30a64 64 0 0 1 64 64" opacity="0.7"/></g>`]);
P.push(['messages', 'Nachrichten', '#60a5fa', '#1d4ed8', `
<path d="M114 46H180A20 20 0 0 1 200 66V98A20 20 0 0 1 180 118L184 138L160 118H114A20 20 0 0 1 94 98V66A20 20 0 0 1 114 46Z" fill="#bfdbfe"/>
<rect x="110" y="68" width="60" height="8" rx="4" fill="#93c5fd"/><rect x="110" y="84" width="40" height="8" rx="4" fill="#93c5fd"/>
<path d="M82 92H160A22 22 0 0 1 182 114V156A22 22 0 0 1 160 178H108L80 202L86 178H82A22 22 0 0 1 60 156V114A22 22 0 0 1 82 92Z" fill="#fff"/>
<circle cx="91" cy="135" r="10" fill="#2563eb"/><circle cx="121" cy="135" r="10" fill="#3b82f6"/><circle cx="151" cy="135" r="10" fill="#60a5fa"/>`]);
P.push(['groups', 'Gruppen', '#c084fc', '#6d28d9', `
<circle cx="70" cy="98" r="19" fill="#ede9fe"/><path d="M34 180c0-26 16-44 36-44s36 18 36 44Z" fill="#ede9fe"/>
<circle cx="172" cy="98" r="19" fill="#ede9fe"/><path d="M136 180c0-26 16-44 36-44s36 18 36 44Z" fill="#ede9fe"/>
<g stroke="#6d28d9" stroke-width="7" paint-order="stroke"><circle cx="121" cy="86" r="26" fill="#fff"/><path d="M73 194c0-34 21-56 48-56s48 22 48 56Z" fill="#fff"/></g>
<circle cx="121" cy="164" r="10" fill="#a855f7"/>`]);
P.push(['history', 'Anrufverlauf', '#818cf8', '#3730a3', `
<circle cx="121" cy="121" r="56" fill="#fff"/>
<g stroke="#c7d2fe" stroke-width="6" stroke-linecap="round"><path d="M121 72v10M121 160v10M72 121h10M160 121h10"/></g>
<path d="M121 121V88M121 121l24 16" stroke="#3730a3" stroke-width="9" stroke-linecap="round" fill="none"/><circle cx="121" cy="121" r="7" fill="#ef4444"/>
<path d="M55.2 83A76 76 0 1 1 64.5 171.9" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round"/>
<path d="M40 100L72 92 47 68Z" fill="#fff" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>`]);
P.push(['service', 'Service (Notruf)', '#f87171', '#991b1b', `
<g stroke="#fff" stroke-width="10" stroke-linecap="round"><path d="M121 36v18M64 62l12 12M178 62l-12 12M40 112h18M184 112h18"/></g>
<path d="M82 164V124a39 39 0 0 1 78 0V164Z" fill="url(#dome)"/>
<path d="M96 126a25 25 0 0 1 18-24" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity="0.85"/>
<rect x="64" y="162" width="114" height="26" rx="8" fill="#1f2937"/><rect x="74" y="170" width="94" height="6" rx="3" fill="#4b5563"/>`,
  `<linearGradient id="dome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fecaca"/><stop offset="1" stop-color="#ef4444"/></linearGradient>`]);
P.push(['banking', 'Banking', '#34d399', '#065f46', `
<path d="M121 44L194 82H48Z" fill="#fff"/><rect x="48" y="82" width="146" height="10" fill="#d1fae5"/>
<g fill="#fff"><rect x="60" y="98" width="18" height="60" rx="3"/><rect x="92" y="98" width="18" height="60" rx="3"/><rect x="124" y="98" width="18" height="60" rx="3"/><rect x="156" y="98" width="18" height="60" rx="3"/></g>
<rect x="44" y="160" width="152" height="12" fill="#d1fae5"/><rect x="36" y="174" width="168" height="12" rx="3" fill="#fff"/>
<circle cx="121" cy="68" r="8" fill="#10b981"/>
<circle cx="174" cy="168" r="30" fill="#fbbf24" stroke="#b45309" stroke-width="6"/>${txt(174, 181, '$', 36, '#92400e')}`]);
P.push(['lifeinvader', 'Lifeinvader', '#fb7185', '#9f1239', feedCard('#e11d48')]);
P.push(['navigation', 'Navigation', '#60a5fa', '#1e40af', `
<path d="M46 70L96 54V184L46 200Z" fill="#e0f2fe"/><path d="M96 54L146 70V200L96 184Z" fill="#bae6fd"/><path d="M146 70L196 54V184L146 200Z" fill="#e0f2fe"/>
<path d="M46 130L96 120 146 138 196 124" fill="none" stroke="#86efac" stroke-width="10" opacity="0.8"/>
<path d="M64 176C86 150 108 168 128 138S166 120 168 116" fill="none" stroke="#f59e0b" stroke-width="7" stroke-linecap="round" stroke-dasharray="2 13"/>
${pin(168, 120, 66, '#ef4444')}`]);
P.push(['vehicle', 'Fahrzeug Orten', '#475569', '#0f172a', `
<ellipse cx="121" cy="194" rx="86" ry="14" fill="none" stroke="#22d3ee" stroke-width="4" opacity="0.5"/>
<ellipse cx="121" cy="194" rx="56" ry="8" fill="none" stroke="#22d3ee" stroke-width="4" opacity="0.8"/>
${carFront('#f8fafc')}
${pin(121, 96, 60, '#22d3ee', '#0f172a')}`]);
P.push(['lottery', 'Lotto', '#fde047', '#d97706', `
<rect x="54" y="150" width="134" height="44" rx="8" fill="#fff"/><path d="M54 166h134" stroke="#fca5a5" stroke-width="2" stroke-dasharray="5 5"/>
<g fill="#e5e7eb"><circle cx="72" cy="182" r="5"/><circle cx="90" cy="182" r="5"/><circle cx="108" cy="182" r="5" fill="#ef4444"/><circle cx="126" cy="182" r="5"/><circle cx="144" cy="182" r="5" fill="#ef4444"/><circle cx="162" cy="182" r="5"/></g>
<circle cx="78" cy="126" r="32" fill="#ef4444"/><circle cx="164" cy="126" r="32" fill="#3b82f6"/><circle cx="121" cy="86" r="36" fill="#10b981"/>
<g fill="#fff"><circle cx="78" cy="126" r="15"/><circle cx="164" cy="126" r="15"/><circle cx="121" cy="86" r="17"/></g>
${txt(78, 133, '7', 20, '#111827')}${txt(164, 133, '3', 20, '#111827')}${txt(121, 94, '21', 20, '#111827')}
<g fill="#fff" opacity="0.5"><ellipse cx="66" cy="108" rx="9" ry="5" transform="rotate(-35 66 108)"/><ellipse cx="152" cy="108" rx="9" ry="5" transform="rotate(-35 152 108)"/><ellipse cx="106" cy="66" rx="10" ry="5" transform="rotate(-35 106 66)"/></g>
<polygon points="${starPts(196, 50, 12, 5, 4)}" fill="#fff"/>`]);
P.push(['weazelnews', 'Weazel News', '#475569', '#0b1120', `
<rect x="40" y="62" width="116" height="134" rx="8" fill="#f8fafc"/>
<rect x="40" y="62" width="116" height="30" rx="8" fill="#dc2626"/><rect x="40" y="84" width="116" height="8" fill="#dc2626"/>
${txt(98, 85, 'NEWS', 22, '#fff', 'letter-spacing="2"')}
<rect x="52" y="102" width="44" height="34" rx="3" fill="#cbd5e1"/>
<g fill="#94a3b8"><rect x="102" y="104" width="44" height="5" rx="2.5"/><rect x="102" y="116" width="44" height="5" rx="2.5"/><rect x="102" y="128" width="34" height="5" rx="2.5"/>
<rect x="52" y="146" width="94" height="5" rx="2.5"/><rect x="52" y="158" width="94" height="5" rx="2.5"/><rect x="52" y="170" width="70" height="5" rx="2.5"/></g>
<rect x="166" y="138" width="14" height="64" rx="6" fill="#111827"/>
<rect x="152" y="116" width="42" height="30" rx="5" fill="#dc2626"/>${txt(173, 138, 'WN', 18, '#fff')}
<circle cx="173" cy="92" r="26" fill="#9ca3af"/><circle cx="173" cy="92" r="26" fill="url(#mesh)"/><path d="M158 80a20 20 0 0 1 14-8" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.7"/>`,
  `<pattern id="mesh" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.4" fill="#374151"/></pattern>`]);
P.push(['calendar', 'Kalender', '#60a5fa', '#1e3a8a', `
<rect x="48" y="58" width="146" height="138" rx="16" fill="#fff"/>
<path d="M48 74a16 16 0 0 1 16-16h114a16 16 0 0 1 16 16v20H48Z" fill="#ef4444"/>
<rect x="76" y="42" width="13" height="32" rx="6.5" fill="#334155"/><rect x="153" y="42" width="13" height="32" rx="6.5" fill="#334155"/>
<g fill="#dbeafe">${[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => `<rect x="${62 + c * 31}" y="${106 + r * 28}" width="23" height="20" rx="5"/>`).join('')).join('')}</g>
<circle cx="135" cy="144" r="15" fill="#ef4444"/><path d="M128 144l5 5 9-10" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`]);
P.push(['races', 'Rennen', '#374151', '#030712', `
<defs><clipPath id="wave"><path d="M82 60C104 46 128 72 150 58S178 50 186 54V126C164 140 140 114 118 128S90 134 82 132Z"/></clipPath></defs>
<g clip-path="url(#wave)"><rect x="80" y="44" width="110" height="96" fill="#fff"/>
<g fill="#111827">${[0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3].map((r) => ((c + r) % 2 ? '' : `<rect x="${80 + c * 22}" y="${44 + r * 24}" width="22" height="24"/>`)).join('')).join('')}</g></g>
<rect x="70" y="46" width="11" height="152" rx="5" fill="#d1d5db"/><circle cx="75.5" cy="44" r="9" fill="#fbbf24"/>
<g stroke="#f97316" stroke-width="7" stroke-linecap="round"><path d="M30 156h28M40 174h24"/></g>
<circle cx="162" cy="168" r="28" fill="#fff" stroke="#f97316" stroke-width="7"/><rect x="155" y="130" width="14" height="10" rx="3" fill="#f97316"/>
<path d="M162 168v-16M162 168l11 7" stroke="#111827" stroke-width="5" stroke-linecap="round"/>`]);
P.push(['competitions', 'Wettbewerbe', '#3b82f6', '#1e3a8a', `
<path d="M86 64H68a20 20 0 0 0 20 34" fill="none" stroke="#f59e0b" stroke-width="10" stroke-linecap="round"/>
<path d="M156 64H174a20 20 0 0 1 -20 34" fill="none" stroke="#f59e0b" stroke-width="10" stroke-linecap="round"/>
<path d="M82 52H160V96a39 39 0 0 1 -78 0Z" fill="url(#gold)"/>
<path d="M96 62v34a25 25 0 0 0 10 20" stroke="#fff" stroke-width="6" stroke-linecap="round" fill="none" opacity="0.55"/>
<path d="M104 92q17-14 34 0q-17 14 -34 0Z" fill="#92400e" opacity="0.75"/><path d="M138 92l11-9v18Z" fill="#92400e" opacity="0.75"/>
<rect x="113" y="134" width="16" height="22" fill="#d97706"/><rect x="92" y="154" width="58" height="14" rx="4" fill="#f59e0b"/>
<rect x="80" y="166" width="82" height="26" rx="6" fill="#78350f"/><rect x="104" y="173" width="34" height="11" rx="2" fill="#fcd34d"/>
<polygon points="${starPts(121, 32, 11, 5)}" fill="#fde68a"/>`,
  `<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset="0.5" stop-color="#fbbf24"/><stop offset="1" stop-color="#d97706"/></linearGradient>`]);
const snakeMotif = `
<rect x="52" y="40" width="138" height="168" rx="22" fill="#1f2937"/>
<rect x="64" y="52" width="114" height="92" rx="8" fill="#a3c94a"/>
<g fill="#233d0b">${[[74, 120], [84, 120], [94, 120], [104, 120], [104, 110], [104, 100], [114, 100], [124, 100], [134, 100], [134, 90], [134, 80], [144, 80]].map(([x, y]) => `<rect x="${x}" y="${y}" width="9" height="9" rx="1.5"/>`).join('')}</g>
<rect x="156" y="66" width="9" height="9" rx="4.5" fill="#b91c1c"/>
<path d="M72 160h12v-10h12v10h12v12h-12v10h-12v-10h-12Z" fill="#4b5563"/>
<circle cx="146" cy="176" r="10" fill="#ef4444"/><circle cx="168" cy="164" r="10" fill="#ef4444"/>
<rect x="104" y="194" width="34" height="6" rx="3" fill="#4b5563"/>`;
P.push(['ringle', 'Ringle (Snake)', '#a3e635', '#3f6212', snakeMotif]);
P.push(['snake', 'Ringle-Spiel (Snake, Ringle-Item)', '#a3e635', '#3f6212', snakeMotif]);
P.push(['taxi', 'Taxi', '#fde047', '#ca8a04', `
<rect x="96" y="78" width="50" height="22" rx="5" fill="#fff" stroke="#111827" stroke-width="4"/>${txt(121, 95, 'TAXI', 14, '#111827')}
${carFront('#1f2937', '#7dd3fc', '#fde047')}
<g fill="#fde047">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${58 + i * 18}" y="${i % 2 ? 140 : 145}" width="9" height="5"/>`).join('')}</g>`]);
P.push(['settings', 'Einstellungen', '#9ca3af', '#374151', `
${gear(110, 118, 64, '#f3f4f6', '#6b7280')}
${gear(176, 178, 30, '#d1d5db', '#4b5563')}`]);
P.push(['profil', 'Profil', '#38bdf8', '#075985', `
<rect x="40" y="62" width="162" height="118" rx="14" fill="#fff"/>
<path d="M40 76a14 14 0 0 1 14-14h134a14 14 0 0 1 14 14v8H40Z" fill="#0ea5e9"/>
<rect x="54" y="96" width="56" height="70" rx="8" fill="#e0f2fe"/>
<circle cx="82" cy="122" r="14" fill="#0284c7"/><path d="M60 166c0-18 10-28 22-28s22 10 22 28Z" fill="#0284c7"/>
<g fill="#94a3b8"><rect x="122" y="102" width="64" height="8" rx="4"/><rect x="122" y="120" width="48" height="7" rx="3.5" fill="#cbd5e1"/><rect x="122" y="136" width="56" height="7" rx="3.5" fill="#cbd5e1"/></g>
<circle cx="168" cy="158" r="12" fill="none" stroke="#f59e0b" stroke-width="4"/><polygon points="${starPts(168, 158, 7, 3)}" fill="#f59e0b"/>`]);

// ---------- Tablet ----------
const T = [];
// Fraktionen: Embleme in Fraktionsfarben + Kürzel-Band
T.push(['lsmc', 'SAMD (Medizin)', '#dc2626', '#450a0a', `
<circle cx="121" cy="104" r="66" fill="#fff"/><circle cx="121" cy="104" r="58" fill="none" stroke="#dc2626" stroke-width="5"/>
<path d="M106 60h30v29h29v30h-29v29h-30v-29h-29v-30h29Z" fill="#dc2626" stroke="#991b1b" stroke-width="3" stroke-linejoin="round"/>
<path d="M58 106h34l8-16 12 32 10-24 6 8h56" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
${ribbon('SAMD', '#7f1d1d', '#fff', '#fca5a5')}`]);
T.push(['lspd', 'SAPD (Polizei)', '#1e40af', '#0a1230', `
<path d="M121 32L180 54C180 110 162 142 121 164C80 142 62 110 62 54Z" fill="url(#gold)"/>
<path d="M121 46L166 63C166 106 152 131 121 149C90 131 76 106 76 63Z" fill="#1e3a8a"/>
<polygon points="${starPts(121, 96, 34, 14)}" fill="url(#gold)" stroke="#78350f" stroke-width="2"/>
<circle cx="121" cy="98" r="9" fill="#1e3a8a"/>
${ribbon('SAPD', '#172554', '#fcd34d', '#fbbf24')}`,
  `<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fef3c7"/><stop offset="0.45" stop-color="#fbbf24"/><stop offset="1" stop-color="#b45309"/></linearGradient>`]);
T.push(['fib', 'FIB', '#1f2937', '#030712', `
<circle cx="121" cy="102" r="68" fill="#0b1324" stroke="#d4af37" stroke-width="6"/>
<circle cx="121" cy="102" r="56" fill="none" stroke="#d4af37" stroke-width="2" stroke-dasharray="4 6"/>
<g fill="#d4af37">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = (i * 45 * Math.PI) / 180; return `<polygon points="${starPts(121 + 62 * Math.cos(a), 102 + 62 * Math.sin(a), 5, 2)}"/>`; }).join('')}</g>
<path d="M70 102Q121 52 172 102Q121 152 70 102Z" fill="#e5e7eb"/>
<circle cx="121" cy="102" r="24" fill="#1d4ed8"/><circle cx="121" cy="102" r="11" fill="#030712"/><circle cx="113" cy="94" r="5" fill="#fff"/>
<path d="M121 46v18M121 140v18M64 102h-8M178 102h8" stroke="#d4af37" stroke-width="4"/>
${ribbon('FIB', '#111827', '#d4af37', '#d4af37', 26)}`]);
T.push(['dmv', 'DMV', '#0d9488', '#042f2e', `
<rect x="40" y="58" width="104" height="68" rx="10" fill="#ccfbf1" transform="rotate(-12 92 92)"/>
<rect x="52" y="70" width="26" height="32" rx="4" fill="#0d9488" transform="rotate(-12 92 92)"/>
<circle cx="134" cy="112" r="52" fill="none" stroke="#fff" stroke-width="13"/>
<circle cx="134" cy="112" r="16" fill="#fff"/>
<path d="M134 112L84 106M134 112L184 106M134 112V164" stroke="#fff" stroke-width="12" stroke-linecap="round"/>
<circle cx="134" cy="112" r="7" fill="#0d9488"/>
${ribbon('DMV', '#134e4a', '#fff', '#5eead4', 26)}`]);
T.push(['goverment', 'GOV (Regierung)', '#6d28d9', '#1e1036', `
<polygon points="${starPts(121, 34, 9, 4)}" fill="#fcd34d"/>
<rect x="118" y="40" width="6" height="14" fill="#fcd34d"/>
<path d="M84 92a37 37 0 0 1 74 0Z" fill="url(#gold)"/><rect x="80" y="90" width="82" height="8" fill="#fcd34d"/>
<path d="M104 92a17 30 0 0 1 34 0" fill="none" stroke="#b45309" stroke-width="3"/>
<path d="M52 118L121 98 190 118Z" fill="#fde68a"/><rect x="52" y="118" width="138" height="8" fill="#fcd34d"/>
<g fill="#fef3c7">${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${60 + i * 22}" y="130" width="12" height="34" rx="2"/>`).join('')}</g>
<rect x="46" y="164" width="150" height="10" rx="2" fill="#fcd34d"/>
${ribbon('GOV', '#3b0764', '#fcd34d', '#fbbf24', 26)}`,
  `<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fef3c7"/><stop offset="0.5" stop-color="#fbbf24"/><stop offset="1" stop-color="#b45309"/></linearGradient>`]);
T.push(['army', 'U.S.ARMY', '#556b2f', '#1a2109', `
<g fill="#a3b18a">${[0, 1, 2, 3, 4, 5].map((i) => `<ellipse cx="${62 + i * 2}" cy="${150 - i * 18}" rx="7" ry="13" transform="rotate(${-40 + i * 10} ${62 + i * 2} ${150 - i * 18})"/><ellipse cx="${180 - i * 2}" cy="${150 - i * 18}" rx="7" ry="13" transform="rotate(${40 - i * 10} ${180 - i * 2} ${150 - i * 18})"/>`).join('')}</g>
<circle cx="121" cy="100" r="54" fill="#d6c9a0"/><circle cx="121" cy="100" r="45" fill="#2f3a14"/>
<polygon points="${starPts(121, 102, 38, 15)}" fill="#fff"/>
<path d="M92 160l29 12 29-12" fill="none" stroke="#d6c9a0" stroke-width="7" stroke-linejoin="round"/>
${ribbon('ARMY', '#2f3a14', '#e9dfbf', '#d6c9a0', 26)}`]);
T.push(['hacker', 'Special Units', '#3f3f46', '#09090b', `
<path d="M121 34L182 62V112C182 140 156 162 121 174C86 162 60 140 60 112V62Z" fill="#18181b" stroke="#f97316" stroke-width="6" stroke-linejoin="round"/>
<circle cx="121" cy="104" r="40" fill="none" stroke="#f97316" stroke-width="6"/><circle cx="121" cy="104" r="18" fill="none" stroke="#fdba74" stroke-width="4"/>
<path d="M121 52v30M121 126v30M69 104h30M143 104h30" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
<circle cx="121" cy="104" r="5" fill="#ef4444"/>
${ribbon('SPECIAL', '#27272a', '#fb923c', '#f97316', 20)}`]);
// Dienst-Apps
T.push(['streifen', 'Streifen', '#2563eb', '#0b1a45', `
<circle cx="112" cy="108" r="30" fill="#ef4444" opacity="0.3"/><circle cx="146" cy="108" r="30" fill="#60a5fa" opacity="0.35"/>
<path d="M20 196L72 170H170L222 196Z" fill="#334155"/><path d="M110 176h22M100 188h42" stroke="#fde047" stroke-width="4"/>
<g transform="translate(-18 -2) scale(1.15)">${carSide('#f8fafc', '#93c5fd', '#1d4ed8', '<rect x="112" y="84" width="17" height="9" rx="3" fill="#ef4444"/><rect x="129" y="84" width="17" height="9" rx="3" fill="#3b82f6"/>')}</g>`]);
T.push(['einsatz', 'Einsatz', '#dc2626', '#3f0a0a', `
<g stroke="#fff" stroke-opacity="0.18" stroke-width="2">${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${36 + i * 34} 30V212M30 ${36 + i * 34}H212"/>`).join('')}</g>
<path d="M40 150C80 120 100 170 140 140S190 110 210 120" stroke="#fde68a" stroke-width="8" fill="none" opacity="0.5"/>
<ellipse cx="121" cy="184" rx="60" ry="14" fill="none" stroke="#fff" stroke-width="4" opacity="0.45"/>
<ellipse cx="121" cy="184" rx="34" ry="8" fill="none" stroke="#fff" stroke-width="4" opacity="0.8"/>
${pin(121, 184, 140, '#fff', '#dc2626')}
${txt(121, 107, '!', 40, '#fff')}`]);
T.push(['akten', 'Akten', '#b45309', '#3b1d06', `
<path d="M44 70a10 10 0 0 1 10-10h40l12 14h82a10 10 0 0 1 10 10v104H44Z" fill="#92400e"/>
<rect x="62" y="52" width="108" height="124" rx="6" fill="#f8fafc" transform="rotate(-6 116 114)"/>
<rect x="74" y="62" width="108" height="124" rx="6" fill="#fff"/>
<g fill="#cbd5e1"><rect x="88" y="80" width="56" height="7" rx="3.5"/><rect x="88" y="96" width="78" height="6" rx="3"/><rect x="88" y="110" width="70" height="6" rx="3"/><rect x="88" y="124" width="74" height="6" rx="3"/></g>
<rect x="88" y="78" width="0" height="0"/>
<path d="M44 112h154v76a10 10 0 0 1-10 10H54a10 10 0 0 1-10-10Z" fill="#f59e0b"/><path d="M44 112h154" stroke="#fcd34d" stroke-width="4"/>
<circle cx="170" cy="160" r="20" fill="none" stroke="#b91c1c" stroke-width="5" transform="rotate(-15 170 160)"/>${txt(170, 166, 'AKTE', 11, '#b91c1c', 'transform="rotate(-15 170 160)"')}
<rect x="62" y="132" width="56" height="8" rx="4" fill="#fde68a"/>`]);
// Darknet und Gruppierungen
T.push(['darknet', 'Darknet (Gruppierung)', '#14532d', '#020a05', `
<g font-family="Consolas,monospace" font-size="15" fill="#22c55e" opacity="0.28">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<text x="18" y="${40 + i * 28}">${['10110 0101 1101 01', '0011 10 1101 0110', '1101 0010 10111 0', '01 1101 0010 1101', '10011 0110 01 101', '0110 1011 0010 11', '1 0110 1101 00101'][i]}</text>`).join('')}</g>
<path d="M121 40C80 40 60 78 60 120V202H182V120C182 78 162 40 121 40Z" fill="#1f2937"/>
<path d="M121 40C96 40 80 58 72 82C84 66 100 58 121 58S158 66 170 82C162 58 146 40 121 40Z" fill="#374151"/>
<path d="M121 72C98 72 88 96 88 120C88 146 104 162 121 162S154 146 154 120C154 96 144 72 121 72Z" fill="#000"/>
<ellipse cx="108" cy="118" rx="7" ry="4" fill="#4ade80"/><ellipse cx="134" cy="118" rx="7" ry="4" fill="#4ade80"/>
<path d="M60 202C70 180 90 170 121 170S172 180 182 202Z" fill="#111827"/>`]);
function gangShield(col1, col2, rim, text, emblem, size = 36) {
  return `<path d="M121 30L184 52V104C184 150 156 180 121 196C86 180 58 150 58 104V52Z" fill="url(#gs)" stroke="${rim}" stroke-width="6" stroke-linejoin="round"/>
<path d="M121 44L172 62V104C172 142 150 166 121 180C92 166 70 142 70 104V62Z" fill="none" stroke="${rim}" stroke-width="2" opacity="0.6"/>
${emblem}
${txt(121, 156, text, size, rim, 'letter-spacing="1"')}`;
}
const gsDefs = (a, b) => `<linearGradient id="gs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
T.push(['LCN', 'Gruppierung LCN (Fraktion 12)', '#3f0d0d', '#0a0202', gangShield('#7a1f1f', '#111', '#d4af37', 'LCN', `
<path d="M121 120V74" stroke="#4d7c0f" stroke-width="5"/><path d="M121 104c-12-2-20-8-22-16 10 0 18 4 22 12Z" fill="#65a30d"/>
<circle cx="121" cy="72" r="18" fill="#b91c1c"/><path d="M109 68a12 12 0 0 1 24 0a8 8 0 0 1-12 6a8 8 0 0 1-12-6Z" fill="#7f1d1d"/><path d="M114 70a7 7 0 0 1 14 0" stroke="#fca5a5" stroke-width="3" fill="none"/>`), gsDefs('#7a1f1f', '#111')]);
T.push(['LSV', 'Gruppierung LSV (Fraktion 13)', '#13274d', '#03060d', gangShield('#1f3d7a', '#111', '#e0e0e0', 'LSV', `
<path d="M94 104L90 62L108 80L121 56L134 80L152 62L148 104Z" fill="#e0e0e0"/><rect x="94" y="104" width="54" height="10" rx="2" fill="#e0e0e0"/>
<g fill="#1f3d7a"><circle cx="108" cy="96" r="4"/><circle cx="121" cy="92" r="5"/><circle cx="134" cy="96" r="4"/></g>`), gsDefs('#1f3d7a', '#111')]);
T.push(['FYB', 'Gruppierung FYB (Fraktion 14)', '#123d1b', '#030a04', gangShield('#1f6b2e', '#111', '#f2f2f2', 'FYB', `
<polygon points="${starPts(121, 88, 30, 12)}" fill="#f2f2f2"/><polygon points="${starPts(121, 88, 14, 6)}" fill="#1f6b2e"/>`), gsDefs('#1f6b2e', '#111')]);
T.push(['highroll', 'Gruppierung Highroll (Fraktion 31)', '#2e1342', '#07020b', gangShield('#4a1f6b', '#111', '#d4af37', 'HR', `
<rect x="90" y="62" width="40" height="40" rx="8" fill="#f8fafc" transform="rotate(-14 110 82)"/>
<g fill="#4a1f6b" transform="rotate(-14 110 82)"><circle cx="100" cy="72" r="4"/><circle cx="110" cy="82" r="4"/><circle cx="120" cy="92" r="4"/></g>
<rect x="116" y="70" width="38" height="38" rx="8" fill="#d4af37" transform="rotate(12 135 89)"/>
<g fill="#2e1342" transform="rotate(12 135 89)"><circle cx="126" cy="80" r="3.6"/><circle cx="144" cy="80" r="3.6"/><circle cx="126" cy="98" r="3.6"/><circle cx="144" cy="98" r="3.6"/></g>`, 42), gsDefs('#4a1f6b', '#111')]);
// Allgemeine Apps
T.push(['company', 'Firma', '#475569', '#111827', `
<rect x="48" y="66" width="62" height="120" rx="4" fill="#e2e8f0"/><rect x="116" y="40" width="76" height="146" rx="4" fill="#f8fafc"/>
<g fill="#38bdf8">${[0, 1, 2, 3, 4].map((r) => [0, 1].map((c) => `<rect x="${58 + c * 24}" y="${78 + r * 20}" width="16" height="12" rx="2"/>`).join('')).join('')}${[0, 1, 2, 3, 4, 5].map((r) => [0, 1, 2].map((c) => `<rect x="${126 + c * 22}" y="${52 + r * 20}" width="14" height="12" rx="2"/>`).join('')).join('')}</g>
<rect x="40" y="184" width="162" height="10" rx="3" fill="#94a3b8"/>
<rect x="104" y="150" width="78" height="52" rx="8" fill="#b45309"/><path d="M128 150v-8a6 6 0 0 1 6-6h18a6 6 0 0 1 6 6v8" fill="none" stroke="#78350f" stroke-width="6"/>
<rect x="104" y="168" width="78" height="6" fill="#78350f"/><rect x="136" y="164" width="14" height="14" rx="3" fill="#fcd34d"/>`]);
T.push(['support', 'Support Computer', '#14b8a6', '#083d3a', `
${headset('#fff', '#ccfbf1')}
<path d="M150 34h50a12 12 0 0 1 12 12v30a12 12 0 0 1-12 12h-26l-16 14v-14h-8a12 12 0 0 1-12-12V46a12 12 0 0 1 12-12Z" fill="#f97316"/>
${txt(175, 76, '?', 34, '#fff')}`]);
T.push(['gifts', 'GIFTS (Geschenke)', '#ec4899', '#6b0f3a', `
<rect x="58" y="104" width="126" height="94" rx="8" fill="#7c3aed"/><rect x="50" y="82" width="142" height="30" rx="6" fill="#8b5cf6"/>
<rect x="110" y="82" width="22" height="116" fill="#fcd34d"/><rect x="58" y="112" width="126" height="8" fill="#5b21b6" opacity="0.6"/>
<path d="M121 82C104 54 74 54 80 72C84 84 104 84 121 82Z" fill="#fbbf24"/><path d="M121 82C138 54 168 54 162 72C158 84 138 84 121 82Z" fill="#fbbf24"/>
<circle cx="121" cy="80" r="9" fill="#f59e0b"/>
<polygon points="${starPts(52, 52, 12, 4, 4)}" fill="#fff"/><polygon points="${starPts(194, 132, 9, 3, 4)}" fill="#fff"/><polygon points="${starPts(186, 46, 7, 2.5, 4)}" fill="#fde68a"/>`]);
T.push(['email', 'E-Mail', '#0ea5e9', '#0c4a6e', `
<rect x="40" y="70" width="152" height="110" rx="12" fill="#fff"/>
<path d="M44 76L116 130a8 8 0 0 0 10 0L188 76" fill="none" stroke="#7dd3fc" stroke-width="8" stroke-linejoin="round"/>
<path d="M44 176L98 124M188 176L136 124" stroke="#e0f2fe" stroke-width="6"/>
<circle cx="182" cy="70" r="26" fill="#ef4444"/>${txt(182, 81, '@', 30, '#fff')}`]);
T.push(['vehicles', 'Fahrzeuge', '#334155', '#0b1120', `
<g transform="translate(-6 -18)">${carSide('#f97316', '#bfdbfe', '#c2410c')}</g>
<rect x="126" y="150" width="46" height="62" rx="16" fill="#111827" stroke="#9ca3af" stroke-width="3" transform="rotate(18 149 181)"/>
<g transform="rotate(18 149 181)"><circle cx="149" cy="168" r="7" fill="#22c55e"/><circle cx="149" cy="188" r="7" fill="#ef4444"/><rect x="139" y="198" width="20" height="5" rx="2.5" fill="#6b7280"/></g>
<circle cx="132" cy="142" r="12" fill="none" stroke="#d1d5db" stroke-width="5"/>`]);
T.push(['vbay', 'Marktplatz', '#fb923c', '#7c2d12', `
<path d="M92 84v-12a29 29 0 0 1 58 0v12" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/>
<path d="M62 84H180L172 196H70Z" fill="#fff"/><path d="M62 84H180L178 104H64Z" fill="#fed7aa"/>
<circle cx="92" cy="96" r="5" fill="#c2410c"/><circle cx="150" cy="96" r="5" fill="#c2410c"/>
<g transform="rotate(-20 150 160)"><path d="M126 138h50a6 6 0 0 1 6 6v32a6 6 0 0 1-6 6h-50l-16-22Z" fill="#fde047" stroke="#a16207" stroke-width="3"/><circle cx="122" cy="160" r="4" fill="#a16207"/>${txt(152, 170, '$', 26, '#a16207')}</g>`]);
T.push(['justice', 'Justiz', '#7f1d1d', '#1f0606', `
<rect x="117" y="46" width="8" height="128" fill="#fcd34d"/><circle cx="121" cy="44" r="9" fill="#fcd34d"/>
<path d="M56 70H186" stroke="#fcd34d" stroke-width="8" stroke-linecap="round"/>
<path d="M66 72L46 124M66 72L86 124M176 72L156 124M176 72L196 124" stroke="#fde68a" stroke-width="2.5"/>
<path d="M40 124h52a26 18 0 0 1-52 0Z" fill="url(#gold)"/><path d="M150 124h52a26 18 0 0 1-52 0Z" fill="url(#gold)"/>
<path d="M90 186a31 14 0 0 1 62 0Z" fill="#fcd34d"/><rect x="78" y="184" width="86" height="12" rx="4" fill="#d97706"/>`,
  `<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset="1" stop-color="#d97706"/></linearGradient>`]);
T.push(['contracts', 'Auftragsbrett', '#3f3f46', '#09090b', `
<rect x="54" y="44" width="134" height="160" rx="12" fill="#92400e"/>
<rect x="66" y="60" width="110" height="136" rx="4" fill="#fafafa"/>
<rect x="96" y="36" width="50" height="24" rx="6" fill="#9ca3af"/><rect x="108" y="42" width="26" height="8" rx="4" fill="#4b5563"/>
<path d="M92 128c0-34 13-50 29-50s29 16 29 50c0 18-13 30-29 30s-29-12-29-30Z" fill="#111827"/>
<ellipse cx="109" cy="112" rx="9" ry="6" fill="#fafafa"/><ellipse cx="133" cy="112" rx="9" ry="6" fill="#fafafa"/><rect x="112" y="134" width="18" height="8" rx="4" fill="#fafafa"/>
<g stroke="#dc2626" stroke-width="5" stroke-linecap="round"><path d="M80 170l8 8 14-16"/><path d="M116 172h44"/><path d="M80 186h0"/></g>`]);
T.push(['islapic', 'IslaPic', '#fb7185', '#6d28d9', `
<rect x="40" y="70" width="162" height="120" rx="20" fill="#fff"/><rect x="74" y="56" width="40" height="20" rx="6" fill="#fff"/>
<circle cx="121" cy="130" r="44" fill="#1f2937"/><circle cx="121" cy="130" r="36" fill="url(#sky)"/>
<path d="M85 140c12-6 24-8 36-8s24 2 36 8v4a36 36 0 0 1-72 0Z" fill="#0ea5e9"/><path d="M98 140a26 8 0 0 1 46 0Z" fill="#fcd34d"/>
<path d="M116 138c2-14 4-24 10-34" stroke="#78350f" stroke-width="4" fill="none" stroke-linecap="round"/>
<path d="M126 104c-8-6-18-6-24 0M126 104c4-8 12-11 20-8M126 104c-2-8-10-12-18-9" stroke="#16a34a" stroke-width="5" fill="none" stroke-linecap="round"/>
<circle cx="140" cy="114" r="6" fill="#fde047"/>
<circle cx="178" cy="92" r="8" fill="#fb7185"/><rect x="54" y="86" width="22" height="10" rx="5" fill="#e5e7eb"/>`,
  `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f472b6"/><stop offset="1" stop-color="#fdba74"/></linearGradient>`]);
// Weitere vorhandene Tablet-Symbole (derzeit nicht in laptopApps vergeben, aber im Ordner vorhanden)
T.push(['lizenzen', 'Lizenzen', '#2563eb', '#172554', `
<rect x="36" y="64" width="170" height="114" rx="14" fill="#fff"/><rect x="36" y="64" width="170" height="26" rx="14" fill="#1d4ed8"/><rect x="36" y="80" width="170" height="10" fill="#1d4ed8"/>
${txt(121, 84, 'LIZENZ', 15, '#fff', 'letter-spacing="3"')}
<rect x="50" y="100" width="48" height="62" rx="6" fill="#dbeafe"/><circle cx="74" cy="122" r="12" fill="#2563eb"/><path d="M56 162c0-16 8-24 18-24s18 8 18 24Z" fill="#2563eb"/>
<g fill="#cbd5e1"><rect x="110" y="104" width="70" height="7" rx="3.5"/><rect x="110" y="120" width="52" height="7" rx="3.5"/><rect x="110" y="136" width="60" height="7" rx="3.5"/></g>
<circle cx="182" cy="160" r="16" fill="#fbbf24"/><polygon points="${starPts(182, 160, 10, 4)}" fill="#fff"/>`]);
T.push(['lsc', 'Tuningwerkstatt (LSC)', '#ea580c', '#431407', `
<path d="M70 196L136 108" stroke="#d1d5db" stroke-width="18" stroke-linecap="round"/>
<path d="M150 58a32 32 0 1 0 22 50l-12-12 4-16 16-4 12 12a32 32 0 0 0-42-30Z" fill="#e5e7eb"/>
<rect x="64" y="58" width="44" height="70" rx="10" fill="#1f2937"/><rect x="72" y="44" width="28" height="18" rx="4" fill="#6b7280"/><rect x="80" y="36" width="12" height="10" rx="2" fill="#ef4444"/>
<rect x="64" y="78" width="44" height="22" fill="#f97316"/>
<g fill="#fdba74" opacity="0.8"><circle cx="58" cy="40" r="4"/><circle cx="48" cy="52" r="3"/><circle cx="60" cy="56" r="3"/></g>`]);
T.push(['lifeinvader', 'Lifeinvader (Tablet)', '#fb7185', '#881337', feedCard('#e11d48')]);
T.push(['lifeinvader_team', 'Lifeinvader-Team', '#fb7185', '#881337', feedCard('#e11d48') + `
<circle cx="184" cy="184" r="28" fill="#2563eb" stroke="#fff" stroke-width="5"/><path d="M171 184l9 9 17-18" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`]);
T.push(['announce', 'Rundmeldung', '#f59e0b', '#7c2d12', `
<path d="M60 100h30l70-40v124l-70-40H60a10 10 0 0 1-10-10v-24a10 10 0 0 1 10-10Z" fill="#fff"/>
<rect x="152" y="56" width="18" height="132" rx="9" fill="#e5e7eb"/>
<path d="M72 144l12 46h22l-10-46" fill="#fde68a"/>
<g stroke="#fff" stroke-width="8" stroke-linecap="round" fill="none"><path d="M184 98a30 30 0 0 1 0 48"/><path d="M196 80a54 54 0 0 1 0 84" opacity="0.6"/></g>`]);
T.push(['locate', 'Orten', '#065f46', '#011f15', `
<circle cx="121" cy="121" r="80" fill="#022c22" stroke="#34d399" stroke-width="4"/>
<g fill="none" stroke="#34d399" stroke-opacity="0.45" stroke-width="3"><circle cx="121" cy="121" r="54"/><circle cx="121" cy="121" r="28"/><path d="M121 41v160M41 121h160"/></g>
<path d="M121 121L121 41A80 80 0 0 1 190 81Z" fill="url(#sweep)"/>
<circle cx="160" cy="80" r="7" fill="#a7f3d0"/><circle cx="92" cy="150" r="5" fill="#34d399"/><circle cx="121" cy="121" r="6" fill="#a7f3d0"/>`,
  `<linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#34d399" stop-opacity="0"/><stop offset="1" stop-color="#34d399" stop-opacity="0.7"/></linearGradient>`]);
T.push(['service', 'Service', '#0284c7', '#082f49', `
<g transform="rotate(45 121 121)"><rect x="111" y="60" width="20" height="120" rx="6" fill="#e5e7eb"/><path d="M98 52a24 24 0 1 0 46 0h-12v14h-22V52Z" fill="#e5e7eb"/><path d="M98 190a24 24 0 1 1 46 0h-12v-14h-22v14Z" fill="#e5e7eb"/></g>
<g transform="rotate(-45 121 121)"><rect x="114" y="104" width="14" height="80" rx="3" fill="#cbd5e1"/><rect x="108" y="52" width="26" height="58" rx="10" fill="#f59e0b"/><rect x="116" y="60" width="4" height="40" rx="2" fill="#fde68a"/></g>`]);
T.push(['settings', 'Einstellungen (Tablet)', '#6b7280', '#1f2937', `${gear(110, 118, 64, '#f3f4f6', '#4b5563')}${gear(176, 178, 30, '#d1d5db', '#374151')}`]);
T.push(['calculator', 'Rechner', '#4b5563', '#111827', `
<rect x="62" y="38" width="118" height="168" rx="16" fill="#e5e7eb"/><rect x="74" y="52" width="94" height="36" rx="6" fill="#1f2937"/>
<text x="160" y="80" text-anchor="end" font-family="Consolas,monospace" font-weight="700" font-size="24" fill="#86efac">1337</text>
<g>${[0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => `<rect x="${74 + c * 24}" y="${98 + r * 25}" width="20" height="20" rx="5" fill="${c === 3 ? '#f97316' : r === 0 ? '#9ca3af' : '#fff'}"/>`).join('')).join('')}</g>`]);
T.push(['internet', 'Internet', '#0ea5e9', '#082f49', `
<circle cx="121" cy="121" r="74" fill="#38bdf8"/>
<path d="M78 72c18 4 22 20 12 30s-28 6-30 22 14 22 8 36c-16-14-26-34-26-56 0-12 4-22 10-32h26Z" fill="#4ade80"/><path d="M134 58c20 0 26 14 40 18s20 24 8 34-34 4-40 22-2 34-20 44c-8-18 4-30-6-46s-22-28-4-48Z" fill="#4ade80"/>
<g fill="none" stroke="#fff" stroke-opacity="0.7" stroke-width="4"><circle cx="121" cy="121" r="74"/><ellipse cx="121" cy="121" rx="32" ry="74"/><path d="M47 121h148M58 86h126M58 156h126"/></g>`]);
T.push(['car', 'Fahrzeug', '#dc2626', '#450a0a', `<g transform="translate(-24 -18) scale(1.2)">${carSide('#f8fafc', '#93c5fd', '#dc2626')}</g><path d="M30 190h182" stroke="#fff" stroke-opacity="0.35" stroke-width="6" stroke-linecap="round"/>`]);
T.push(['velo', 'Fahrzeugortung (Velo)', '#4f46e5', '#1e1b4b', `<g transform="translate(-18 4) scale(1.15)">${carSide('#e0e7ff', '#a5b4fc', '#4338ca')}</g>${pin(121, 118, 76, '#22d3ee', '#1e1b4b')}`]);

// ---------- Schreiben ----------
const manifest = { phone: [], tablet: [] };
for (const [name, title, c1, c2, motif, defs] of P) {
  fs.writeFileSync(path.join(OUT_PHONE, name + '.svg'), phone(name, title, c1, c2, motif, defs));
  manifest.phone.push([name, title]);
}
for (const [name, title, c1, c2, motif, defs] of T) {
  fs.writeFileSync(path.join(OUT_TAB, name + '.svg'), tablet(name, title, c1, c2, motif, defs));
  manifest.tablet.push([name, title]);
}
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(manifest, null, 1));
console.log('Handy', P.length, 'Tablet', T.length);
