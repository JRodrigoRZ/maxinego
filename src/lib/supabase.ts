/**
 * CentralBo — Cliente Supabase Seguro (Solo Credenciales Públicas Anon)
 * 
 * SEGURIDAD:
 * - Utiliza exclusivamente la publishable/anon key pública en el cliente web.
 * - NUNCA utilices ni importes la clave service_role en el frontend del navegador.
 * - Las políticas RLS de PostgreSQL de la Fase 1 garantizan el aislamiento multi-tenant.
 */

import { createClient } from '@supabase/supabase-js';
import {startRecoveryTracker} from './passwordRecovery';
const recoveryLocation=typeof window==='undefined'||!window.location?null:{pathname:window.location.pathname,search:window.location.search,hash:window.location.hash};

const metaEnv =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env
    : (typeof process !== 'undefined' && process.env ? (process.env as Record<string, string>) : ({} as Record<string, string>));
const supabaseUrl =
  metaEnv.VITE_SUPABASE_URL ||
  (typeof process !== 'undefined' ? process.env.VITE_SUPABASE_URL : '') ||
  'https://wuerdwkcpurbtcwyqjep.supabase.co';
const supabaseAnonKey =
  metaEnv.VITE_SUPABASE_ANON_KEY ||
  (typeof process !== 'undefined' ? process.env.VITE_SUPABASE_ANON_KEY : '') ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind1ZXJkd2tjcHVyYnRjd3lxamVwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg3NDk3NjksImV4cCI6MjEwNDMyNTc2OX0.H-lIv4hMO8ER3JhosGy6FSlNceWEvSEdja9FWBVfN8c';

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    '[CentralBo] Supabase client initialized with missing environment credentials. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'implicit',
  },
});
export const passwordRecovery=startRecoveryTracker(supabase,recoveryLocation);

/**
 * Función de diagnóstico no destructiva para verificar conectividad con Supabase Maxinego
 * Consulta únicamente el catálogo público para confirmar que la API responde.
 */
export async function testMaxinegoConnection(): Promise<{
  connected: boolean;
  message: string;
  endpoint: string;
  latencyMs?: number;
}> {
  const start = performance.now();
  try {
    const { error } = await supabase
      .from('stores')
      .select('id, name, status')
      .limit(1);

    const latencyMs = Math.round(performance.now() - start);

    if (error) {
      // Incluso si la tabla estuviera vacía o con RLS restrictivo, una respuesta HTTP 200/400 de Supabase indica conectividad
      return {
        connected: false,
        message: `Error de respuesta: ${error.message}`,
        endpoint: supabaseUrl,
        latencyMs,
      };
    }

    return {
      connected: true,
      message: 'Conexión activa y validada con Supabase Maxinego',
      endpoint: supabaseUrl,
      latencyMs,
    };
  } catch (err: unknown) {
    const latencyMs = Math.round(performance.now() - start);
    const errorMessage = err instanceof Error ? err.message : 'Fallo de red desconocido';
    return {
      connected: false,
      message: `No se pudo alcanzar el endpoint: ${errorMessage}`,
      endpoint: supabaseUrl,
      latencyMs,
    };
  }
}

// Alias de retrocompatibilidad técnica
export const testCentralBoConnection = testMaxinegoConnection;

// Distinct, memory-only session on the same project for the clinical pilot.
// It cannot inherit or overwrite the commercial panel's persisted login.
export function createClinicalPilotClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {storageKey:'maxinego-salud-pilot',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global: {fetch:(input,init)=>fetch(input,{...init,cache:'no-store'})},
  });
}

// Distinct in-memory clinical session; never reuse commercial or pilot credentials.
export function createClinicalRealClient() {
 return createClient(supabaseUrl,supabaseAnonKey,{auth:{storageKey:'maxinego-salud-real',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,cache:'no-store'})}});
}
