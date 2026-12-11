// Realtime room layer.
// Uses Supabase Realtime (broadcast + presence) when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are set,
// otherwise falls back to BroadcastChannel so several tabs on one computer can play together (handy for dev).
import { createClient } from '@supabase/supabase-js';

const SB_URL = import.meta.env.VITE_SUPABASE_URL;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const usingSupabase = Boolean(SB_URL && SB_KEY);

/**
 * @param {string} room
 * @param {{id:string,name:string,role:string,color:string}} me
 * @param {{onMessage:(type:string,data:any,from:string)=>void, onPeers:(peers:any[])=>void, onStatus?:(s:string)=>void}} h
 */
export function connect(room, me, h) {
  return usingSupabase ? supabaseTransport(room, me, h) : localTransport(room, me, h);
}

function supabaseTransport(room, me, h) {
  const sb = createClient(SB_URL, SB_KEY, { realtime: { params: { eventsPerSecond: 30 } } });
  const ch = sb.channel(`dm-table:${room}`, {
    config: { broadcast: { self: false, ack: false }, presence: { key: me.id } },
  });
  ch.on('broadcast', { event: 'msg' }, ({ payload }) => {
    if (payload && payload.from !== me.id) h.onMessage(payload.t, payload.d, payload.from);
  });
  ch.on('presence', { event: 'sync' }, () => {
    const state = ch.presenceState();
    h.onPeers(Object.values(state).map((arr) => arr[arr.length - 1]));
  });
  ch.subscribe(async (status) => {
    h.onStatus?.(status);
    if (status === 'SUBSCRIBED') {
      await ch.track({ id: me.id, name: me.name, role: me.role, color: me.color });
      send('hello', {});
    }
  });
  function send(t, d) {
    return ch.send({ type: 'broadcast', event: 'msg', payload: { t, d, from: me.id } });
  }
  return {
    send,
    updateMe(patch) { Object.assign(me, patch); ch.track({ id: me.id, name: me.name, role: me.role, color: me.color }); },
    close() { sb.removeChannel(ch); },
  };
}

function localTransport(room, me, h) {
  const bc = new BroadcastChannel(`dm-table:${room}`);
  const peers = new Map();
  peers.set(me.id, { ...me, seen: Infinity });
  const emitPeers = () => h.onPeers([...peers.values()].map(({ seen, ...p }) => p));
  bc.onmessage = (e) => {
    const { t, d, from } = e.data || {};
    if (!t || from === me.id) return;
    if (t === '__presence') {
      const isNew = !peers.has(from);
      peers.set(from, { ...d, seen: Date.now() });
      if (isNew) { emitPeers(); post('__presence', me); }
      return;
    }
    if (t === '__bye') { peers.delete(from); emitPeers(); return; }
    h.onMessage(t, d, from);
  };
  function post(t, d) { bc.postMessage({ t, d, from: me.id }); }
  const beat = setInterval(() => {
    post('__presence', me);
    const now = Date.now();
    let changed = false;
    for (const [id, p] of peers) if (id !== me.id && now - p.seen > 6000) { peers.delete(id); changed = true; }
    if (changed) emitPeers();
  }, 2000);
  addEventListener('beforeunload', () => post('__bye', {}));
  queueMicrotask(() => {
    h.onStatus?.('SUBSCRIBED');
    emitPeers();
    post('__presence', me);
    post('hello', {});
  });
  return {
    send: (t, d) => post(t, d),
    updateMe(patch) { Object.assign(me, patch); peers.set(me.id, { ...me, seen: Infinity }); emitPeers(); post('__presence', me); },
    close() { clearInterval(beat); post('__bye', {}); bc.close(); },
  };
}
