export const join = (...parts) => parts.filter((p) => p !== '' && p != null).join('/').replace(/\\/g, '/').replace(/\/+/g, '/');
export const dirname = (p) => String(p).replace(/\\/g, '/').replace(/\/[^/]*$/, '') || '/';
export default { join, dirname };
