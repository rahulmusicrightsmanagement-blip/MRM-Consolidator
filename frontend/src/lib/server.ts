/** v2.7.0: the database server behind the app is busy and sometimes does not answer. The app then says so in one line at
 *  the top and asks again by itself – it does not show an empty or broken page. No React here: unit-tested in Node. */
export const SERVER_STATE_EVENT = 'mrm:server-state'

/** Why nothing can be loaded now ('' – the server answers). */
let trouble = ''
export const serverTrouble = () => trouble

/** api.ts: what the last answer said. */
export function noteTrouble(text: string) {
  if (text === trouble) return
  trouble = text
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SERVER_STATE_EVENT))
}

/** Loading is tried again after these waits (ms) while the database does not answer – every 5 s for 10 minutes, so a page
 *  opens by itself when it is back; a save never is tried again by itself. */
export const AGAIN: number[] = Array(120).fill(5000)

/** What is being asked again now, by its address: a page opened five times meanwhile still asks for it once. */
const waiting = new Map<string, Promise<unknown>>()

/** work(), again after each wait as long as it fails with such an error; one row of tries per key. */
export async function askAgain<T>(key: string, work: () => Promise<T>, such: (e: unknown) => boolean, waits = AGAIN,
  sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))): Promise<T> {
  try { return await work() } catch (e) {
    if (!waits.length || !such(e)) throw e
    const tries = async () => {
      for (let i = 0; ; i++) {
        await sleep(waits[i])
        try { return await work() } catch (e) { if (i + 1 >= waits.length || !such(e)) throw e }
      }
    }
    let row = waiting.get(key) as Promise<T> | undefined
    if (!row) {
      row = tries().finally(() => waiting.delete(key))
      waiting.set(key, row)
    }
    return row
  }
}
