// Werktage für die Wiedervorlage: Montag bis Freitag, ohne gesetzliche
// Feiertage in Baden-Württemberg. Rechnet nur mit 'YYYY-MM-DD'-Strings (kein UTC-Versatz).

function toDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function toStr(d) {
  return d.toISOString().slice(0, 10);
}
function plusTage(s, n) {
  const d = toDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return toStr(d);
}

// Ostersonntag (Gauß/Meeus).
function ostersonntag(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31);
  const tag = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}

const cache = new Map();
export function feiertageBW(y) {
  if (cache.has(y)) return cache.get(y);
  const os = ostersonntag(y);
  const set = new Set([
    `${y}-01-01`, // Neujahr
    `${y}-01-06`, // Heilige Drei Könige
    plusTage(os, -2), // Karfreitag
    plusTage(os, 1), // Ostermontag
    `${y}-05-01`, // Tag der Arbeit
    plusTage(os, 39), // Christi Himmelfahrt
    plusTage(os, 50), // Pfingstmontag
    plusTage(os, 60), // Fronleichnam
    `${y}-10-03`, // Tag der Deutschen Einheit
    `${y}-11-01`, // Allerheiligen
    `${y}-12-25`,
    `${y}-12-26`,
  ]);
  cache.set(y, set);
  return set;
}

export function istWerktag(s) {
  const wd = toDate(s).getUTCDay();
  if (wd === 0 || wd === 6) return false;
  return !feiertageBW(Number(s.slice(0, 4))).has(s);
}

// n Werktage nach (n > 0) bzw. vor (n < 0) dem Datum s.
export function plusWerktage(s, n) {
  let d = s;
  const step = n >= 0 ? 1 : -1;
  let rest = Math.abs(n);
  while (rest > 0) {
    d = plusTage(d, step);
    if (istWerktag(d)) rest -= 1;
  }
  return d;
}

// Nächster Werktag ab s (s selbst, falls Werktag).
export function naechsterWerktag(s) {
  let d = s;
  while (!istWerktag(d)) d = plusTage(d, 1);
  return d;
}

export function werktageZwischen(von, bis) {
  // Anzahl Werktage in (von, bis]; negativ, wenn bis vor von liegt.
  if (bis === von) return 0;
  const step = bis > von ? 1 : -1;
  let n = 0;
  let d = von;
  while (d !== bis) {
    d = plusTage(d, step);
    if (istWerktag(d)) n += step;
  }
  return n;
}

export { plusTage };
