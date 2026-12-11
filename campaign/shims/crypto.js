// Only used to name things by their contents; a simple hash is enough in the browser.
export function createHash() {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const api = {
    update(s) { for (const ch of String(s)) { const c = ch.codePointAt(0); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); } return api; },
    digest() { return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0'); },
  };
  return api;
}
export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
export default { createHash, randomBytes };
