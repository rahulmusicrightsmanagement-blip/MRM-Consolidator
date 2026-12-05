/** v2.5.8: every answer of the server names the version it runs (X-MRM-Version). A page loaded before an update keeps
 *  its old code until it is reloaded – so when the server's version is not the page's, the app offers a reload. */
export const SERVER_VERSION_EVENT = 'mrm:server-version'

/** The version to offer a reload for: the server's, when it is not this page's. */
export function reloadFor(page: string, server: string | null | undefined): string | null {
  const s = (server ?? '').trim()
  return s && s !== page.trim() ? s : null
}

let latest = ''

/** The version the server last answered with ('' before the first answer). */
export const serverVersion = () => latest

/** api.ts: note the version that answered; tells the app once per version. */
export function noteServerVersion(server: string | null) {
  const s = (server ?? '').trim()
  if (!s || s === latest) return
  latest = s
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SERVER_VERSION_EVENT, { detail: s }))
}
