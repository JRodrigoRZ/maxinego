import React from 'react';
import { validBookingDate } from '../../lib/bookingTime';

export function RenewalDate({ date }: { date: string | null }) {
  if (!validBookingDate(date)) {
    return <span className="text-slate-400">Sin fecha registrada</span>;
  }
  const [year, month, day] = date.split('-');
  return (
    <time dateTime={date} className="font-mono font-semibold text-cyan-300">
      {`${day}/${month}/${year}`}
    </time>
  );
}
