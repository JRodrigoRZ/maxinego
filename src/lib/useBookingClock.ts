import { useEffect, useState } from 'react';
import { bookingClock } from './bookingTime';

export function useBookingClock() {
  const [clock, setClock] = useState(() => bookingClock());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      setClock(bookingClock());
      timer = setTimeout(refresh, 60000 - Date.now() % 60000);
    }
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return clock;
}
