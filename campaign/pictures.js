// Where the table's pictures go (map pictures, a converted campaign's maps and art): a storage bucket
// beside the realtime channel, so every screen can load them. The website passes /maps/<name> through to it
// (vercel.json). Until that bucket exists, adding a picture says so plainly and nothing else breaks.
const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const MAX = 15 * 1024 * 1024;
let off = '';

function sniff(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ['png', 'image/png'];
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['jpg', 'image/jpeg'];
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return ['gif', 'image/gif'];
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return ['webp', 'image/webp'];
  return null;
}

export function createPictures() {
  const done = new Set();
  return {
    why: () => off || 'the picture store could not be reached.',
    /** Stores a picture and returns its address (/maps/<name>), named by its contents so the same one is kept once. */
    async put(bytes) {
      const kind = sniff(bytes);
      if (!kind) throw new Error('That is not a picture the maps can use (PNG, JPEG, WebP or GIF).');
      if (bytes.length > MAX) throw new Error('That picture is too big (15 MB at most).');
      if (!URL_ || !KEY) { off = 'this site has no picture store (it runs without Supabase).'; throw new Error(`Pictures cannot be added: ${off}`); }
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 24);
      const name = `${hash}.${kind[0]}`;
      if (done.has(name)) return `/maps/${name}`;
      let r;
      try {
        r = await fetch(`${URL_}/storage/v1/object/maps/${name}`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'content-type': kind[1], 'cache-control': 'max-age=31536000' }, body: bytes });
      } catch (e) { off = 'the picture store could not be reached.'; throw new Error(`Pictures cannot be added: ${off}`); }
      const said = r.ok ? '' : await r.text().catch(() => '');
      if (!r.ok && r.status !== 409 && !/Duplicate|already exists/i.test(said)) {
        off = r.status === 404 || r.status === 400 || r.status === 403 ? 'picture storage is not switched on for this site yet.' : `the picture store said ${r.status}.`;
        throw new Error(`Pictures cannot be added: ${off}`);
      }
      off = '';
      done.add(name);
      return `/maps/${name}`;
    },
  };
}
