/**
 * MD5 als Port der Hilfsfunktion aus IslandV-Client/module/window/login/index.js.
 * Der Client sendet – wie bisher – md5(Passwort) an den Server, damit bestehende Hashes
 * (SHA1(md5(Passwort))) weiter gültig bleiben. Wie im Original werden Zeichen über charCodeAt
 * verarbeitet (nur für Zeichen < 256 identisch zu einem UTF-8-MD5).
 */
export function md5(input: string): string {
  const hc = '0123456789abcdef';
  const rh = (n: number) => {
    let s = '';
    for (let j = 0; j <= 3; j++) s += hc.charAt((n >> (j * 8 + 4)) & 0x0f) + hc.charAt((n >> (j * 8)) & 0x0f);
    return s;
  };
  const ad = (x: number, y: number) => {
    const l = (x & 0xffff) + (y & 0xffff);
    const m = (x >> 16) + (y >> 16) + (l >> 16);
    return (m << 16) | (l & 0xffff);
  };
  const rl = (n: number, c: number) => (n << c) | (n >>> (32 - c));
  const cm = (q: number, a: number, b: number, x: number, s: number, t: number) => ad(rl(ad(ad(a, q), ad(x, t)), s), b);
  const ff = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) => cm((b & c) | (~b & d), a, b, x, s, t);
  const gg = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) => cm((b & d) | (c & ~d), a, b, x, s, t);
  const hh = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) => cm(b ^ c ^ d, a, b, x, s, t);
  const ii = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) => cm(c ^ (b | ~d), a, b, x, s, t);
  const sb = (x: string) => {
    const nblk = ((x.length + 8) >> 6) + 1;
    const blks = new Array<number>(nblk * 16).fill(0);
    let i = 0;
    for (; i < x.length; i++) blks[i >> 2]! |= x.charCodeAt(i) << ((i % 4) * 8);
    blks[i >> 2]! |= 0x80 << ((i % 4) * 8);
    blks[nblk * 16 - 2] = x.length * 8;
    return blks;
  };
  const x = sb(input);
  let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
  for (let i = 0; i < x.length; i += 16) {
    const [oa, ob, oc, od] = [a, b, c, d];
    const X = (k: number) => x[i + k]!;
    a = ff(a, b, c, d, X(0), 7, -680876936); d = ff(d, a, b, c, X(1), 12, -389564586); c = ff(c, d, a, b, X(2), 17, 606105819); b = ff(b, c, d, a, X(3), 22, -1044525330);
    a = ff(a, b, c, d, X(4), 7, -176418897); d = ff(d, a, b, c, X(5), 12, 1200080426); c = ff(c, d, a, b, X(6), 17, -1473231341); b = ff(b, c, d, a, X(7), 22, -45705983);
    a = ff(a, b, c, d, X(8), 7, 1770035416); d = ff(d, a, b, c, X(9), 12, -1958414417); c = ff(c, d, a, b, X(10), 17, -42063); b = ff(b, c, d, a, X(11), 22, -1990404162);
    a = ff(a, b, c, d, X(12), 7, 1804603682); d = ff(d, a, b, c, X(13), 12, -40341101); c = ff(c, d, a, b, X(14), 17, -1502002290); b = ff(b, c, d, a, X(15), 22, 1236535329);
    a = gg(a, b, c, d, X(1), 5, -165796510); d = gg(d, a, b, c, X(6), 9, -1069501632); c = gg(c, d, a, b, X(11), 14, 643717713); b = gg(b, c, d, a, X(0), 20, -373897302);
    a = gg(a, b, c, d, X(5), 5, -701558691); d = gg(d, a, b, c, X(10), 9, 38016083); c = gg(c, d, a, b, X(15), 14, -660478335); b = gg(b, c, d, a, X(4), 20, -405537848);
    a = gg(a, b, c, d, X(9), 5, 568446438); d = gg(d, a, b, c, X(14), 9, -1019803690); c = gg(c, d, a, b, X(3), 14, -187363961); b = gg(b, c, d, a, X(8), 20, 1163531501);
    a = gg(a, b, c, d, X(13), 5, -1444681467); d = gg(d, a, b, c, X(2), 9, -51403784); c = gg(c, d, a, b, X(7), 14, 1735328473); b = gg(b, c, d, a, X(12), 20, -1926607734);
    a = hh(a, b, c, d, X(5), 4, -378558); d = hh(d, a, b, c, X(8), 11, -2022574463); c = hh(c, d, a, b, X(11), 16, 1839030562); b = hh(b, c, d, a, X(14), 23, -35309556);
    a = hh(a, b, c, d, X(1), 4, -1530992060); d = hh(d, a, b, c, X(4), 11, 1272893353); c = hh(c, d, a, b, X(7), 16, -155497632); b = hh(b, c, d, a, X(10), 23, -1094730640);
    a = hh(a, b, c, d, X(13), 4, 681279174); d = hh(d, a, b, c, X(0), 11, -358537222); c = hh(c, d, a, b, X(3), 16, -722521979); b = hh(b, c, d, a, X(6), 23, 76029189);
    a = hh(a, b, c, d, X(9), 4, -640364487); d = hh(d, a, b, c, X(12), 11, -421815835); c = hh(c, d, a, b, X(15), 16, 530742520); b = hh(b, c, d, a, X(2), 23, -995338651);
    a = ii(a, b, c, d, X(0), 6, -198630844); d = ii(d, a, b, c, X(7), 10, 1126891415); c = ii(c, d, a, b, X(14), 15, -1416354905); b = ii(b, c, d, a, X(5), 21, -57434055);
    a = ii(a, b, c, d, X(12), 6, 1700485571); d = ii(d, a, b, c, X(3), 10, -1894986606); c = ii(c, d, a, b, X(10), 15, -1051523); b = ii(b, c, d, a, X(1), 21, -2054922799);
    a = ii(a, b, c, d, X(8), 6, 1873313359); d = ii(d, a, b, c, X(15), 10, -30611744); c = ii(c, d, a, b, X(6), 15, -1560198380); b = ii(b, c, d, a, X(13), 21, 1309151649);
    a = ii(a, b, c, d, X(4), 6, -145523070); d = ii(d, a, b, c, X(11), 10, -1120210379); c = ii(c, d, a, b, X(2), 15, 718787259); b = ii(b, c, d, a, X(9), 21, -343485551);
    a = ad(a, oa); b = ad(b, ob); c = ad(c, oc); d = ad(d, od);
  }
  return rh(a) + rh(b) + rh(c) + rh(d);
}
