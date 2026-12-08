# Eén aanvraag met meerdere reserveringen

## Wat er nu misgaat
- Inplannen vanuit een aanvraag: kies je in het reserveringsvenster een herhaling of meerdere losse datums, dan wordt alleen de eerste datum aangemaakt. In de agenda en op de pagina Reserveringen werkt een reeks wel; op de aanvraagpagina niet.
- Reserveringsbevestiging: toont één datum (de vroegste bevestigde reservering, ook als die al voorbij is), met de zaal en tijden van alleen die dag.

## Wat ik ga doen
1. Reeks inplannen vanuit de aanvraag
   - Het venster "Maak optie / reservering" op de aanvraagpagina maakt voortaan alle gekozen datums aan (elke week, om de 2 weken, elke maand, elk kwartaal of losse datums), allemaal gekoppeld aan deze aanvraag.
   - Is een datum bezet, dan worden de vrije datums wel aangemaakt en zie je in één melding welke datums zijn overgeslagen en waarom.
2. Bevestiging met alle datums
   - Bij één dag blijft de bevestiging precies zoals nu.
   - Bij meerdere dagen komt in het bestaande veld Datum een lijst, één regel per dag: datum, tijd en zaal, bijvoorbeeld "12-01-2027, 17:00 – 20:00, Vergaderzaal 1.03".
   - Alleen komende reserveringen tellen mee; dagen die al voorbij zijn staan er niet op. Zijn alle dagen voorbij, dan staan ze er allemaal op.
   - Starttijd, eindtijd, zaal, opstelling en aantal gasten: gelijk voor alle dagen → die waarde; verschillen ze → "zie datums" (aantal gasten: het hoogste aantal).
   - De begroting blijft die van de getekende offerte.
3. Praktijksteun
   - Met de knop "Bestaande reserveringen koppelen" hang je de bestaande reeks aan de aanvraag; daarna toont de bevestiging alle gekoppelde komende datums.

## Technische details
- `src/pages/InquiryDetailPage.tsx`: in `onSubmit` van `NewReservationDialog` de datums uitrekenen uit `repeatType`/`repeatCount`/`specificDates` en per datum `addBooking` aanroepen met `inquiryId`. De datumberekening die nu in `ReserveringenPage.tsx` staat naar een gedeelde helper in `src/lib/` verplaatsen (met test) en op beide plekken gebruiken.
- `supabase/functions/_shared/reservering.ts` `buildReserveringData`: bookings groeperen per dag, komende dagen kiezen (parameter `today` als ISO-datum), bij meer dan één dag `reservering_datum` als lijst en de overige velden zoals hierboven. Eén dag = huidig gedrag ongewijzigd.
- `stage-reservering/index.ts`: alleen de datum van vandaag (Europe/Amsterdam) doorgeven; verder ongewijzigd.
- Tests in `reservering.test.ts`: één dag ongewijzigd; drie dagen met gelijke zaal/tijd; dagen met verschillende zaal/tijd; verleden dagen uitgesloten.
- `stage-reservering` opnieuw deployen. Geen migratie. Niets publiceren.

## Aandachtspunt
- Het veld Datum in CliqCRM moet een lange tekst met regeleinden aankunnen; bij 30 datums wordt het een lijst van 30 regels. Past dat niet in het sjabloon, dan is een apart veld alsnog nodig.
