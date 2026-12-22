import { TIRCE_TRIAL_DELAY, TIRCE_TRIAL_EVENT, TIRCE_TRIAL_SLUG } from '../lib/panelTirceTrial.js';
import { createClient } from '@supabase/supabase-js';
import { sendNotification } from 'web-push';
import { timingSafeEqual } from 'node:crypto';
import { PANEL_PUSH_PILOT_SLUG } from '../lib/panelPushPilot.js';

const validKey = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' && /^[\w-]+$/.test(value) && Buffer.from(value, 'base64url').length === bytes;

export function allowedEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.href !== value || url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return false;
    const host = url.hostname;
    return url.pathname.length > 1 && (
      host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' ||
      host === 'web.push.apple.com' || host.endsWith('.push.apple.com') ||
      host === 'notify.windows.com' || host.endsWith('.notify.windows.com')
    );
  } catch { return false; }
}

// A provider acknowledgement does not prove the OS displayed the notice.
export function classifyPushFailure(error: unknown) {
  const raw = (error as { statusCode?: unknown } | null)?.statusCode;
  const status = typeof raw === 'number' && Number.isInteger(raw) && raw >= 400 && raw <= 599 ? raw : null;
  const outcome = status === 404 || status === 410 ? 'expired' :
    status !== null && status < 500 && status !== 408 && status !== 429 ? 'rejected' : 'deferred';
  return { outcome, status };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Authorization');
  const url = process.env.PANEL_PUSH_SUPABASE_URL;
  // Reuse only the credential already configured for this exact application DB.
  // No alternate-project fallback and no credential lookup in the browser.
  const appUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL)?.replace(/\/$/, '');
  const role = process.env.PANEL_PUSH_SERVICE_ROLE_KEY ||
    (url && appUrl && url.replace(/\/$/, '') === appUrl ? process.env.SUPABASE_SERVICE_ROLE_KEY : undefined);
  const publicKey = process.env.PANEL_PUSH_PUBLIC_KEY;
  const privateKey = process.env.PANEL_PUSH_PRIVATE_KEY;
  const subject = process.env.PANEL_PUSH_CONTACT;
  const dispatchToken = process.env.PANEL_PUSH_DISPATCH_TOKEN;
  const pilotTenant = process.env.PANEL_PUSH_PILOT_TENANT_ID;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // No production-project fallback. Environments without all configuration are inert.
  if (process.env.PANEL_PUSH_ENABLED !== '1' || !url || !role || !pilotTenant || !uuid.test(pilotTenant) || !validKey(publicKey, 65) ||
      !validKey(privateKey, 32) || !subject?.startsWith('mailto:') || !dispatchToken || dispatchToken.length < 32) {
    return res.status(503).json({ error: 'Web Push todavía no está habilitado.' });
  }
  if (req.method !== 'POST') return res.status(405).end();
  const token = typeof req.headers?.authorization === 'string' ? /^Bearer ([^\s]+)$/.exec(req.headers.authorization)?.[1] : null;
  if (!token) return res.status(401).end();
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).end();
  const manualTrial = body.action === 'tirce_trial';
  const tircePilot = process.env.PANEL_PUSH_TIRCE_PILOT_TENANT_ID;
  const pinnedTirce = !!tircePilot && uuid.test(tircePilot) && body.tenant === tircePilot;
  if (manualTrial && (!pinnedTirce || !allowedEndpoint(body.endpoint))) return res.status(403).end();
  if (body.action === 'dispatch' && body.tenant != null && body.tenant !== pilotTenant) return res.status(403).end();
  if (body.action !== 'dispatch' && !pinnedTirce && body.tenant !== pilotTenant) return res.status(403).end();
  const db = createClient(url, role, { auth: { persistSession: false, autoRefreshToken: false } });
  // The browser can only subscribe its own authenticated account. A global
  // administrator uses their existing active role, never a merchant's identity.
  async function verifiedMembership(tenant: string, user: string, requiredTenant?: string) {
    const allowedGlobal = user === process.env.SUPERADMIN_AUTH_USER_ID?.trim().toLowerCase();
    if (allowedGlobal) {
      let query = db.from('store_users').select('tenant_id').eq('user_id', user)
        .eq('is_active', true).eq('role', 'superadmin');
      if (requiredTenant) query = query.eq('tenant_id', requiredTenant);
      const global = await query.order('tenant_id').limit(1).maybeSingle();
      if (global.error) throw global.error;
      if (global.data) return global.data.tenant_id as string;
    }
    if (requiredTenant && requiredTenant !== tenant) return null;
    const scoped = await db.from('store_users').select('tenant_id').eq('tenant_id', tenant)
      .eq('user_id', user).eq('is_active', true).in('role', ['admin','staff']).maybeSingle();
    if (scoped.error) throw scoped.error;
    return scoped.data?.tenant_id as string | undefined;
  }
  const finish = async (id: string) => {
    const result = await db.from('panel_push_jobs').delete().eq('id', id);
    if (result.error) throw result.error;
  };
  if (body.action === 'dispatch') {
    const supplied = Buffer.from(token), expected = Buffer.from(dispatchToken);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return res.status(403).end();
  }
  try {
    const auth = body.action === 'dispatch' ? null : await db.auth.getUser(token);
    if (auth && (auth.error || !auth.data.user)) return res.status(401).end();
    const pilot = await db.from('stores').select('id').eq('id', pilotTenant)
      .eq('slug', PANEL_PUSH_PILOT_SLUG).eq('status', 'inactivo').maybeSingle();
    if (pilot.error || pilot.data?.id !== pilotTenant) return res.status(503).json({ error: 'Piloto Web Push no disponible.' });
    let tirceAuthorization: string | null = null;
    if (pinnedTirce) {
      // Tirce is a real shop. This configuration is a manual SuperAdmin
      // test only; never grant staff access or hook its real order/booking events.
      const user = auth?.data.user?.id;
      if (!user || user !== process.env.SUPERADMIN_AUTH_USER_ID?.trim().toLowerCase()) return res.status(403).end();
      const [shop, global] = await Promise.all([
        db.from('stores').select('id').eq('slug', TIRCE_TRIAL_SLUG).eq('id', tircePilot)
          .in('status', ['activo','prueba']).maybeSingle(),
        db.from('store_users').select('tenant_id').eq('user_id', user).eq('role','superadmin')
          .eq('is_active', true).order('tenant_id').limit(1).maybeSingle(),
      ]);
      if (shop.error || global.error) throw shop.error ?? global.error;
      if (!shop.data || !global.data) return res.status(403).end();
      tirceAuthorization = global.data.tenant_id;
    }

    if (manualTrial) {
      const user = auth?.data.user?.id;
      if (!user || !tirceAuthorization) return res.status(403).end();
      const sub = await db.from('panel_push_subscriptions').select('id,endpoint,p256dh,auth_secret,member_tenant_id')
        .eq('tenant_id', tircePilot).eq('endpoint', body.endpoint).eq('user_id', user)
        .eq('member_tenant_id', tirceAuthorization).maybeSingle();
      if (sub.error) throw sub.error;
      if (!sub.data) return res.status(404).json({ error: 'Activá Web Push en Tirce desde este navegador.' });
      const s = sub.data;
      const globalRole = async () => db.from('store_users').select('id').eq('tenant_id', s.member_tenant_id)
        .eq('user_id', user).eq('role', 'superadmin').eq('is_active', true).maybeSingle();
      const approved = await globalRole();
      if (approved.error) throw approved.error;
      if (!approved.data) return res.status(403).end();
      // A single-attempt marker tied to the selected Tirce device. It never
      // creates an order or enters the dispatcher (its lease never falls due
      // before expiry). The existing UNIQUE constraint prevents double-clicks.
      const marker = await db.from('panel_push_jobs').insert({
        subscription_id: s.id, kind: 'order', event_id: TIRCE_TRIAL_EVENT,
        attempts: 3, available_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      }).select('id').single();
      if (marker.error?.code === '23505') return res.status(409).json({ error: 'Este navegador ya usó su único envío de prueba.' });
      if (marker.error || !marker.data) throw marker.error;
      await new Promise(resolve => setTimeout(resolve, TIRCE_TRIAL_DELAY));
      const [stillApproved, stillSubscribed] = await Promise.all([
        globalRole(),
        db.from('panel_push_subscriptions').select('id').eq('id', s.id).eq('tenant_id', tircePilot)
          .eq('user_id', user).eq('endpoint', s.endpoint).maybeSingle(),
      ]);
      if (stillApproved.error || stillSubscribed.error) throw stillApproved.error ?? stillSubscribed.error;
      if (!stillApproved.data || !stillSubscribed.data) return res.status(403).end();
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_secret } },
          JSON.stringify({ kind: 'tirce-trial', tenant: tircePilot, tag: marker.data.id }), {
            vapidDetails: { subject, publicKey, privateKey }, TTL: 90, timeout: 4500,
            topic: marker.data.id.replaceAll('-', ''),
          });
        console.info('[tirce-trial]', { accepted: true });
        return res.status(200).json({ accepted: true });
      } catch (error) {
        const outcome = classifyPushFailure(error);
        console.info('[tirce-trial]', { accepted: false, ...outcome });
        return res.status(200).json({ accepted: false, ...outcome });
      }
    }
    if (body.action === 'dispatch') {
      const jobs = await db.rpc('claim_panel_push');
      if (jobs.error) throw jobs.error;
      const outcomes = { accepted: 0, rejected: 0, expired: 0, deferred: 0, skipped: 0 };
      const providerStatus: Record<number, number> = {};
      // Bounded concurrency; the lease prevents overlapping workers claiming the same jobs.
      for (let i = 0; i < jobs.data.length; i += 10) {
        await Promise.all(jobs.data.slice(i, i + 10).map(async (job: any) => {
          const row = await db.from('panel_push_subscriptions').select('id,tenant_id,user_id,member_tenant_id,endpoint,p256dh,auth_secret')
            .eq('id', job.subscription_id).eq('tenant_id', pilotTenant).maybeSingle();
          if (row.error) throw row.error;
          const s = row.data;
          if (!s || s.tenant_id !== pilotTenant) { outcomes.skipped++; return finish(job.id); }
          const access = await verifiedMembership(s.tenant_id, s.user_id, s.member_tenant_id);
          if (!access || !allowedEndpoint(s.endpoint)) { outcomes.skipped++; return finish(job.id); }
          try {
            await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_secret } },
              JSON.stringify({ kind: job.kind, tenant: s.tenant_id, tag: job.id }), {
                vapidDetails: { subject, publicKey, privateKey }, TTL: 120, timeout: 4500,
                topic: job.id.replaceAll('-', ''),
              });
          } catch (error) {
            const { outcome, status } = classifyPushFailure(error);
            outcomes[outcome]++;
            if (status !== null) providerStatus[status] = (providerStatus[status] ?? 0) + 1;
            if (outcome === 'expired') {
              const deletion = await db.from('panel_push_subscriptions').delete().eq('tenant_id', pilotTenant).eq('endpoint', s.endpoint);
              if (deletion.error) throw deletion.error;
              return;
            }
            if (outcome === 'rejected') return finish(job.id);
            return; // Timeout/transient error: retry once the lease expires.
          }
          outcomes.accepted++;
          await finish(job.id);
        }));
      }
      return res.status(200).json({ processed: jobs.data.length, outcomes, providerStatus });
    }

    if (!['status', 'enable', 'disable'].includes(body.action)) return res.status(400).end();
    const user = auth?.data.user?.id;
    if (!user) return res.status(401).end();
    const memberTenant = body.action === 'disable' ? null : tirceAuthorization || await verifiedMembership(body.tenant, user);
    if (body.action !== 'disable' && !memberTenant) return res.status(403).end();
    if (body.action === 'status' && body.endpoint == null) return res.status(200).json({ enabled: false, publicKey });
    if (!allowedEndpoint(body.endpoint)) return res.status(400).end();
    const records = db.from('panel_push_subscriptions');
    if (body.action === 'enable') {
      if (!validKey(body.p256dh, 65) || !validKey(body.auth, 16)) return res.status(400).end();
      const result = await records.upsert({
        tenant_id: body.tenant, user_id: user, member_tenant_id: memberTenant, endpoint: body.endpoint, p256dh: body.p256dh, auth_secret: body.auth,
      }, { onConflict: 'tenant_id,user_id,endpoint' });
      if (result.error) throw result.error;
      return res.status(200).json({ enabled: true, publicKey });
    }
    if (body.action === 'disable') {
      const result = await records.delete().eq('tenant_id', body.tenant).eq('user_id', user).eq('endpoint', body.endpoint);
      if (result.error) throw result.error;
      return res.status(200).json({ enabled: false, publicKey });
    }
    const result = await records.select('id').eq('tenant_id', body.tenant).eq('user_id', user).eq('endpoint', body.endpoint).maybeSingle();
    if (result.error) throw result.error;
    return res.status(200).json({ enabled: !!result.data, publicKey });
  } catch {
    return res.status(503).json({ error: 'No se pudo comprobar Web Push. Volvé a intentar.' });
  }
}
