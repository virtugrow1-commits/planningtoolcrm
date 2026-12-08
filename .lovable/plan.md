# Fout bij "Reserveringsbevestiging klaarzetten" (ANV-001822, Praktijksteun)

## Wat er misgaat
- De aanvraag ANV-001822 (Daniëlle Webber, Praktijksteun) heeft geen voorkeursdatum en er hangt geen enkele reservering aan de aanvraag zelf.
- Het klaarzetten weigert daarom terecht, met de melding: "Deze aanvraag heeft geen datum. Maak eerst een reservering of vul een voorkeursdatum in."
- Het scherm toont die melding niet, maar de nietszeggende tekst "Edge Function returned a non-2xx status code". Daardoor lijkt het een storing.
- Daniëlle Webber heeft wel 52 reserveringen in de agenda (maart 2026 t/m december 2027, 30 daarvan nog in de toekomst), maar die zijn aan geen enkele aanvraag gekoppeld. Zij heeft daarnaast drie aanvragen zonder datum in stadium Reservering (ANV-001822, ANV-001825, ANV-001930). Het systeem kan dus niet zelf weten welke reserveringen bij welke aanvraag horen.

## Wat ik ga doen
1. Duidelijke foutmelding in het scherm
   - Bij "Reserveringsbevestiging klaarzetten" en "Offerte klaarzetten" de echte melding tonen in plaats van de technische tekst.
2. Reserveringen aan een aanvraag koppelen
   - Op de aanvraagpagina een knop "Bestaande reserveringen koppelen". Die toont de reserveringen van dezelfde contactpersoon (en hetzelfde bedrijf) die nog bij geen aanvraag horen, met datum, tijd en ruimte, standaard alleen de toekomstige.
   - Je vinkt aan welke bij deze aanvraag horen; ze worden aan de aanvraag gekoppeld en kunnen ook weer worden losgekoppeld.
   - Verschijnt de melding "geen datum", dan staat de knop "Bestaande reserveringen koppelen" er direct bij.
3. Daarna werkt het klaarzetten voor deze aanvraag: de bevestiging gebruikt de gekoppelde reserveringen.

Ik koppel zelf geen van de 52 reserveringen: alleen jij weet welke bij welke van de drie aanvragen horen.

## Technische details
- `src/components/inquiry/InquiryDetailsTab.tsx`: in de catch van `handleStageReservering` en `handleStageOfferte` de response-body uitlezen met de bestaande helper in `src/lib/ghlSync.ts` (FunctionsHttpError → `context.clone().json()` → `error`).
- Nieuw dialoogvenster `LinkBookingsDialog` in `src/components/inquiry/`: query `bookings` op `contact_id` (of `company_id`) met `inquiry_id is null`, status confirmed/option; opslaan = `update bookings set inquiry_id`. Eerst controleren of de aanvraagpagina al een koppelmogelijkheid heeft en die dan hergebruiken.
- Geen migratie, geen wijziging aan `stage-reservering` (de controle zelf is juist). Niets publiceren.

## Optionele ideeën
- Een reeks in één keer koppelen (alle reserveringen met dezelfde titel/ruimte/weekdag).
