-- Synthetische Demodaten für die Fallliste (nur Testumgebung, NIE in Produktion einspielen).
-- Patientennummern beginnen mit 999, damit sie nicht mit echten iVoris-Nummern verwechselt werden.
truncate faelle, fall_ereignisse, unterschrift_zuordnung cascade;
delete from funnel_entries where werttyp in ('planbesprechung', 'unterschriebene_unterlagen');

-- Drei Arzt-Tipps von heute -> Platzhalter "Zuordnen"
with e as (
  insert into funnel_entries (datum, uhrzeit, standort, bereich, mitarbeiter, werttyp)
  values (current_date, '09:40', 'Stadttheater', 'Planbesprechungszimmer', 'DR', 'planbesprechung'),
         (current_date, '10:15', 'Stadttheater', 'Planbesprechungszimmer', 'AH', 'planbesprechung'),
         (current_date, '11:30', 'Stadttheater', 'Planbesprechungszimmer', 'DR', 'planbesprechung')
  returning id, datum, standort, mitarbeiter)
insert into faelle (standort, pb_entry_id, pb_datum, arzt) select standort, id, datum, mitarbeiter from e;

-- Offene Fälle, heute fällig
insert into faelle (standort, pb_datum, arzt, patientennummer, kostentraeger, behandlungsart, status, wiedervorlage, grund, versuche_in_folge, notiz, offen_seit) values
 ('Stadttheater', current_date - 10, 'DR', '99900412', 'privat', 'aligner', 'offen', current_date, null, 0, null, current_date - 10),
 ('Stadttheater', current_date - 24, 'AH', '99900187', 'privat', null, 'offen', current_date, 'ueberlegt', 0, 'Vater entscheidet, abends besser', current_date - 24),
 ('Stadttheater', current_date - 30, 'DR', '99900233', 'gkv', 'festsitzend', 'offen', current_date, null, 1, null, current_date - 30),
 ('Stadttheater', current_date - 5, 'AH', '99900950', 'privat', 'aligner', 'offen', current_date + 2, null, 0, null, current_date - 5);
-- Unterschrieben, Start noch nicht vereinbart
insert into faelle (standort, pb_datum, arzt, patientennummer, kostentraeger, status, unterschrieben_am, angenommen_am, wiedervorlage) values
 ('Stadttheater', current_date - 14, 'DR', '99900321', 'privat', 'unterschrieben', current_date - 5, current_date - 5, current_date);
-- Ältere Kohorten für die Auswertung
insert into faelle (standort, pb_datum, arzt, patientennummer, kostentraeger, status, unterschrieben_am, angenommen_am, ablehnungsgrund)
select 'Stadttheater', d, 'DR', null, case when i % 3 = 0 then 'gkv' else 'privat' end,
       case when i % 4 = 0 then 'abgelehnt' when i % 5 = 0 then 'ruhend' else 'begonnen' end,
       case when i % 4 <> 0 and i % 5 <> 0 then d + (i * 7 % 70) end,
       case when i % 4 <> 0 and i % 5 <> 0 then d + (i * 7 % 70) end,
       case when i % 4 = 0 then (array['kosten','zeitpunkt','andere_praxis'])[1 + i % 3] end
from generate_series(1, 60) i, lateral (select current_date - 250 + i * 3 as d) x;
