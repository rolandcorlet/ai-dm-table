// The line between the DM's browser (which runs the game) and every other screen, over the table's
// realtime channel. Big messages are cut into pieces, because a channel message has a size limit.
import { connect } from '../src/net.js';

const PIECE = 48000;
let seq = 0;

export function openLink(room, me, { onMessage, onPeers, onStatus }) {
  const parts = new Map(); // from|k -> pieces
  const net = connect(`C-${room}`, me, {
    onStatus,
    onPeers,
    onMessage(t, d, from) {
      if (t !== 'm' || !d) return; // 'hello' and friends are not ours
      if (d.to && d.to !== me.id) return;
      if (d.n === 1) { deliver(d.s, from); return; }
      const id = `${from}|${d.k}`;
      const got = parts.get(id) || [];
      got[d.i] = d.s;
      parts.set(id, got);
      if (got.filter((x) => x != null).length === d.n) { parts.delete(id); deliver(got.join(''), from); }
      if (parts.size > 40) parts.delete(parts.keys().next().value);
    },
  });
  function deliver(s, from) {
    let msg; try { msg = JSON.parse(s); } catch { return; }
    onMessage(msg.t, msg.d, from);
  }
  let chain = Promise.resolve();
  return {
    /** to: a peer id, or null for everyone */
    send(to, t, d) {
      const s = JSON.stringify({ t, d });
      const k = ++seq;
      const n = Math.max(1, Math.ceil(s.length / PIECE));
      // pieces go out one after another, in order, a few at a time so the channel is not flooded
      chain = chain.then(async () => {
        for (let i = 0; i < n; i++) {
          await net.send('m', { to, k, i, n, s: s.slice(i * PIECE, (i + 1) * PIECE) });
          if (n > 1 && i % 4 === 3) await new Promise((r) => setTimeout(r, 120));
        }
      }).catch(() => {});
      return chain;
    },
    close: () => net.close(),
  };
}
