import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Session } from './protocol';
import { ApiError } from './request-error';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const forceLocal = import.meta.env.VITE_BATTLE_BACKEND === 'local';

if (!forceLocal && Boolean(url) !== Boolean(key)) {
  throw new Error('Укажите обе переменные VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY');
}

export const isCloud = Boolean(url && key && !forceLocal);

function client(role: string) {
  return createClient(url!, key!, {
    auth: { storageKey: 'dinner-supabase-' + role, detectSessionInUrl: role === 'admin' },
  });
}

// Separate storage lets a device join as a guest without replacing the host session.
export const adminClient = isCloud ? client('admin') : null;
const guestClient = isCloud ? client('guest') : null;
const cloudSessionToken = 'supabase';
let guestSignIn: Promise<void> | undefined;

function requireGuest(createSession: boolean) {
  if (!guestSignIn) {
    guestSignIn = (async () => {
      const { data, error } = await guestClient!.auth.getSession();
      if (error) throw error;
      if (data.session) return;
      if (!createSession) throw new ApiError(401, 'Войдите в комнату снова');
      const result = await guestClient!.auth.signInAnonymously();
      if (result.error?.status === 429) {
        throw new ApiError(429, 'Слишком много входов из этой сети. Попробуйте чуть позже');
      }
      if (result.error?.code === 'anonymous_provider_disabled') {
        throw new ApiError(503, 'Вход гостей ещё не включён в Supabase');
      }
      if (result.error) throw result.error;
    })().finally(() => { guestSignIn = undefined; });
  }
  return guestSignIn;
}

async function rpc<T>(client: SupabaseClient, name: string, args: object | undefined, signal: AbortSignal) {
  const { data, status, error } = await client.rpc(name, args).abortSignal(signal);
  if (error) {
    if (status === 0 || signal.aborted) throw new Error(error.message);
    if (error.code === 'PGRST202') {
      throw new ApiError(503, 'Таблицы игры ещё не настроены в Supabase');
    }
    throw new ApiError(status, error.message);
  }
  return data as T;
}

export async function adminAccess(signal: AbortSignal) {
  const { data, error, status } = await adminClient!.rpc('dinner_admin_access')
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(5000)]));
  // Older databases still enforce the same permissions on every room action.
  if (error?.code === 'PGRST202') return true;
  if (error) throw new ApiError(status, 'Не удалось проверить доступ к пульту');
  return data === true;
}

async function cloudSession(name: string, args: object | undefined, client: SupabaseClient, signal: AbortSignal) {
  const room = await rpc<{ code: string }>(client, name, args, signal);
  return { code: room.code, token: cloudSessionToken } satisfies Session;
}

export async function cloudRequest<T>(route: string, body: object | undefined, signal: AbortSignal): Promise<T> {
  const admin = adminClient!;
  const guest = guestClient!;
  if (route === '/network') return { address: null } as T;
  if (route === '') return await cloudSession('dinner_create', undefined, admin, signal) as T;

  const [, code, action] = route.split('/');
  const data = body as Record<string, unknown> | undefined;
  switch (action) {
    case 'join':
      await requireGuest(true);
      return await cloudSession('dinner_join', { p_code: code, p_name: data?.name }, guest, signal) as T;
    case 'score':
      await requireGuest(false);
      return rpc<T>(guest, 'dinner_score', {
        p_code: code, p_round_id: data?.roundId, p_taps: data?.taps,
      }, signal);
    case 'kick':
      return rpc<T>(admin, 'dinner_kick', { p_code: code, p_round_id: data?.roundId, p_player_id: data?.playerId }, signal);
    case 'start':
    case 'end':
    case 'reset':
      return rpc<T>(admin, 'dinner_round', {
        p_code: code, p_round_id: data?.roundId, p_action: action, p_target: data?.target ?? null,
      }, signal);
    case 'guest':
      await requireGuest(false);
      return rpc<T>(guest, 'dinner_read', { p_code: code, p_view: action }, signal);
    case 'screen':
    case 'host':
      return rpc<T>(action === 'host' ? admin : guest, 'dinner_read', { p_code: code, p_view: action }, signal);
    default:
      throw new ApiError(404, 'Страница не найдена');
  }
}

export function watchCloudRoom(route: string, onChange: () => void, signal: AbortSignal) {
  const [, code, view] = route.split('/');
  if (!isCloud || (view !== 'host' && view !== 'screen')) return;

  void (async () => {
    const supabase = view === 'host' ? adminClient! : guestClient!;
    if (view === 'screen') {
      await requireGuest(true);
      await rpc(supabase, 'dinner_watch', { p_code: code }, AbortSignal.any([signal, AbortSignal.timeout(5000)]));
    }
    if (signal.aborted) return;
    const channel = supabase.channel('dinner:' + code).on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'dinner_room_events', filter: 'code=eq.' + code,
    }, onChange).subscribe(status => { if (status === 'SUBSCRIBED') onChange(); });
    signal.addEventListener('abort', () => { void supabase.removeChannel(channel); }, { once: true });
  })().catch(() => {
    // Scheduled HTTP snapshots also cover a disconnected or unavailable subscription.
  });
}
