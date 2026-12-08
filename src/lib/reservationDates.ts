/** Datums van een reservering met herhaling: de eerste datum telt mee in het aantal; "specifiek" gebruikt alleen de gekozen datums. */
export interface RepeatInput {
  date: string;
  repeatType: 'eenmalig' | 'week' | '2weken' | 'maand' | 'kwartaal' | 'specifiek';
  repeatCount: number;
  specificDates: string[];
}

export function expandReservationDates(form: RepeatInput): string[] {
  if (form.repeatType === 'specifiek') return [...new Set(form.specificDates)].sort();
  const count = form.repeatType === 'eenmalig' ? 1 : Math.max(1, form.repeatCount);
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(form.date + 'T00:00:00');
    if (form.repeatType === 'week') d.setDate(d.getDate() + i * 7);
    else if (form.repeatType === '2weken') d.setDate(d.getDate() + i * 14);
    else if (form.repeatType === 'maand') d.setMonth(d.getMonth() + i);
    else if (form.repeatType === 'kwartaal') d.setMonth(d.getMonth() + i * 3);
    dates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return dates;
}
