import { promotionDay } from './promotionDates';
import { useEffect, useState } from 'react';
import { bookingClock } from './bookingTime';

export function useBookingClock() {
  return useClock(bookingClock);
}

// El catálogo solo debe actualizarse cuando cambia el día, no cada minuto.
export function usePromotionDay() {
  return useClock(promotionDay);
}

function useClock<T>(read: () => T) {
  const [clock, setClock] = useState<T>(() => read());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      setClock(read());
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
  }, [read]);
  return clock;
}
