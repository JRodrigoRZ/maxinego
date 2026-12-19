import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { indexContacts } from '../../lib/ownerContact';
import type { UserSummary } from '../../lib/userDirectory';
import type { SuperAdminUserRecord } from '../../types';

type Directory = { summary: UserSummary; users?: SuperAdminUserRecord[] };
type Result<T> = { owner: string; attempt: number; view: string; data: T | null };

function useDirectoryRead<T>(view: string, parse: (body: any) => T) {
  const { user } = useAuth();
  const owner = user?.profile === 'superadmin' ? user.id : null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result<T> | null>(null);

  useEffect(() => {
    if (!owner) {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const finish = (data: T | null) => {
      if (!signal.aborted) setResult({ owner, attempt, view, data });
    };
    async function load() {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (signal.aborted) return;
      if (error || !session?.access_token || session.user.id !== owner) return finish(null);
      const response = await fetch('/api/commercial/metrics?view=' + view, {
        signal, cache: 'no-store', headers: { Authorization: 'Bearer ' + session.access_token },
      });
      if (!response.ok) return finish(null);
      const body = await response.json();
      finish(body?.success ? parse(body) : null);
    }
    load().catch(() => finish(null));
    return () => controller.abort();
  }, [owner, attempt, view, parse]);

  const current = owner && result?.owner === owner && result.attempt === attempt && result.view === view
    ? result : null;
  return {
    owner, loading: !!owner && !current, data: current?.data ?? null,
    retry: useCallback(() => setAttempt(value => value + 1), []),
  };
}

function parseSummary(body: Directory) {
  if (!Number.isSafeInteger(body.summary?.all)) throw new Error('Falta el resumen.');
  return body;
}

function parseUsers(body: Directory) {
  parseSummary(body);
  if (!Array.isArray(body.users) || body.users.length !== body.summary.all) throw new Error('Directorio incompleto.');
  return body;
}

export function useUserDirectory(detail = false) {
  return useDirectoryRead(detail ? 'users&detail=1' : 'users', detail ? parseUsers : parseSummary);
}

function parseContacts(body: { contacts: unknown }) {
  return indexContacts(body.contacts);
}

export function useOwnerPhones() {
  const source = useDirectoryRead('owner-phones', parseContacts);
  useEffect(() => {
    if (!source.owner) return;
    window.addEventListener('focus', source.retry);
    return () => window.removeEventListener('focus', source.retry);
  }, [source.owner, source.retry]);
  return source;
}
