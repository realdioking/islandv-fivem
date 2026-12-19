/**
 * MEMROW 19.12.2026 (Betreiberwunsch): Mitgliederlisten der Fraktions-Laptops einzeilig wie in der Special-Units-App.
 * v-member-rows misst je Liste den längsten Namen und Rang und gibt beide als Mindestbreite vor (style/member_rows.css) –
 * nichts bricht um oder wird gekürzt, die Spalten bleiben bündig. Verborgene Reiter messen 0 und werden beim Öffnen neu gemessen.
 */
export function fitMemberRows(list) {
  const rows = [...list.querySelectorAll('.member_row')]
  if (!rows.length || !rows[0].offsetWidth) return
  const cells = (n) => rows.map((r) => r.children[n]).filter(Boolean)
  list.classList.add('member_rows_measure')
  const widest = (n) => Math.max(0, ...cells(n).map((el) => el.offsetWidth)) + 1
  const sizes = { name: widest(0), rank: widest(1) }
  list.classList.remove('member_rows_measure')
  // in vh wie das übrige Tablet, damit die Breite eine andere Fenstergröße übersteht
  for (const k of Object.keys(sizes)) list.style.setProperty('--mr-' + k, ((sizes[k] / window.innerHeight) * 100).toFixed(3) + 'vh')
}

export const memberRows = { inserted: fitMemberRows, componentUpdated: fitMemberRows }
