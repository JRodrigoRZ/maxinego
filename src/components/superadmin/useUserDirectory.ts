import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import type { UserSummary } from '../../lib/userDirectory';
import type { SuperAdminUserRecord } from '../../types';

type Directory = { summary: UserSummary; users?: SuperAdminUserRecord[] };
type Result = { owner: string; attempt: number; detail: boolean; data: Directory | null };

export function useUserDirectory(detail = false) {
  const { user } = useAuth();
  const owner = user?.profile === 'superadmin' ? user.id : null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!owner) {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const finish = (data: Directory | null) => {
      if (!signal.aborted) setResult({ owner, attempt, detail, data });
    };
    async function load() {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (signal.aborted) return;
      if (error || !session?.access_token || session.user.id !== owner) return finish(null);
      const response = await fetch('/api/commercial/metrics?view=users' + (detail ? '&detail=1' : ''), {
        signal, cache: 'no-store', headers: { Authorization: 'Bearer ' + session.access_token },
      });
      if (!response.ok) return finish(null);
      const body = await response.json();
      if (!body.success || !Number.isSafeInteger(body.summary?.all) ||
          (detail && (!Array.isArray(body.users) || body.users.length !== body.summary.all))) return finish(null);
      finish(body);
    }
    load().catch(() => finish(null));
    return () => controller.abort();
  }, [owner, attempt, detail]);

  const current = owner && result?.owner === owner && result.attempt === attempt && result.detail === detail
    ? result : null;
  return {
    owner, loading: !!owner && !current, data: current?.data ?? null,
    retry: () => setAttempt(value => value + 1),
  };
}
