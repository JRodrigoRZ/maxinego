import { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';

export function useMotionPreference() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

export function MotionToggle({ id, paused, subject, onToggle }: { id?: string; paused: boolean; subject: string; onToggle: () => void }) {
  const label = paused ? `Reanudar movimiento de ${subject}` : `Pausar movimiento de ${subject}`;
  return (
    <button id={id} type="button" aria-label={label} title={label} onClick={onToggle}
      className="inline-grid h-11 w-11 shrink-0 place-items-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white">
      {paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
    </button>
  );
}
