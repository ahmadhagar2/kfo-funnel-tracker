// Aufruf: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { istWerktag, plusWerktage, naechsterWerktag } from '../server/werktage.mjs';
import { normNummer } from '../server/faelle.mjs';

test('Feiertage Baden-Württemberg', () => {
  for (const d of ['2026-12-25', '2026-12-26', '2027-01-01', '2027-01-06', '2027-03-26', '2027-03-29',
    '2027-05-01', '2027-05-06', '2027-05-17', '2027-05-27', '2027-10-03', '2027-11-01']) {
    assert.equal(istWerktag(d), false, d);
  }
  assert.equal(istWerktag('2026-12-24'), true);
  assert.equal(istWerktag('2026-12-31'), true);
  assert.equal(istWerktag('2027-01-09'), false); // Samstag
});

test('Werktage zählen', () => {
  assert.equal(plusWerktage('2026-12-23', 2), '2026-12-28');
  assert.equal(plusWerktage('2026-12-21', 7), '2026-12-31');
  assert.equal(plusWerktage('2026-12-21', 21), '2027-01-22');
  assert.equal(plusWerktage('2027-09-01', -15), '2027-08-11');
  assert.equal(naechsterWerktag('2027-01-02'), '2027-01-04');
});

test('Patientennummer wie in iVoris (8 Stellen, führende Nullen)', () => {
  assert.equal(normNummer('1234'), '00001234');
  assert.equal(normNummer(' 0001 2345'), '00012345');
  assert.equal(normNummer('123456789'), null);
  assert.equal(normNummer('12a'), null);
  assert.equal(normNummer(''), null);
});
