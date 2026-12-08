# Foutmelding "useInquiriesContext must be used within InquiriesProvider"

## Wat er aan de hand is
- De opbouw van de app klopt: het menu (AppLayout) staat binnen de InquiriesProvider, en die bestanden zijn niet gewijzigd.
- De fout ontstond in de preview terwijl ik de aanvraagpagina aanpaste. De preview ververste toen alleen een deel van de app, waardoor het menu en de rest van de app even niet meer op elkaar aansloten. Dat is te zien aan de foutregel zelf: die verwijst naar tussentijds herladen bestanden.
- Er zijn geen gegevens verloren gegaan en de live app is niet geraakt.

## Wat ik ga doen
1. De preview volledig herladen en als ingelogde gebruiker controleren dat de aanvraagpagina weer opent zonder foutmelding. Je kunt dit ook zelf meteen doen door de preview te verversen.
2. Voorkomen dat dit terugkomt: zorgen dat de gedeelde gegevens van aanvragen een tussentijdse verversing van de preview overleven, zodat een aanpassing aan een scherm de app niet meer laat vastlopen.
3. Niets publiceren, geen wijzigingen aan functies of gegevens.

## Technische details
- `src/App.tsx` regel 68-99: `InquiriesProvider` > `BookingsProvider` > `AppLayout`; correct.
- Oorzaak: HMR laadde `InquiriesContext.tsx` opnieuw (`?t=...`), waardoor `createContext` een nieuw contextobject maakte terwijl de gemounte provider nog het oude gebruikte.
- Oplossing: in `src/contexts/InquiriesContext.tsx` het contextobject in ontwikkelmodus hergebruiken over herlaadbeurten (bewaren via `import.meta.hot.data`), zonder gedrag in de live app te wijzigen. Daarna nagaan of `BookingsContext` en de andere contexten in `src/contexts/` hetzelfde patroon nodig hebben.
