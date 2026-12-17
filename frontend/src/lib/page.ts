/** v2.6.0: this browser tab, as the server knows it: its own saves are never in its way. (No crypto.randomUUID: the site
 *  may run without HTTPS.) */
export const PAGE = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
