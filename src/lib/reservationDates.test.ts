import { describe, expect, it } from 'vitest';
import { expandReservationDates } from './reservationDates';

const base = { date: '2027-01-12', repeatCount: 1, specificDates: [] as string[] };

describe('expandReservationDates', () => {
  it('eenmalig geeft alleen de gekozen datum', () => {
    expect(expandReservationDates({ ...base, repeatType: 'eenmalig', repeatCount: 5 })).toEqual(['2027-01-12']);
  });
  it('elke week 3x geeft drie datums met een week ertussen', () => {
    expect(expandReservationDates({ ...base, repeatType: 'week', repeatCount: 3 })).toEqual(['2027-01-12', '2027-01-19', '2027-01-26']);
  });
  it('om de 2 weken en elke maand', () => {
    expect(expandReservationDates({ ...base, repeatType: '2weken', repeatCount: 2 })).toEqual(['2027-01-12', '2027-01-26']);
    expect(expandReservationDates({ ...base, repeatType: 'maand', repeatCount: 3 })).toEqual(['2027-01-12', '2027-02-12', '2027-03-12']);
  });
  it('losse datums: alleen de gekozen datums, niet de formulierdatum', () => {
    expect(expandReservationDates({ ...base, repeatType: 'specifiek', specificDates: ['2027-03-02', '2027-02-17'] })).toEqual(['2027-02-17', '2027-03-02']);
  });
});
