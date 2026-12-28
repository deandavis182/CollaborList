// One tiny key/value table, used to reopen the app instantly (and offline) from the last snapshot.
const open = () => new Promise((resolve, reject) => {
  const r = indexedDB.open('collaborlist', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('kv')
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})
async function run(mode, fn) {
  if (typeof indexedDB === 'undefined') return undefined
  try {
    const db = await open()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode)
      const req = fn(tx.objectStore('kv'))
      tx.oncomplete = () => { db.close(); resolve(req.result) }
      tx.onerror = () => { db.close(); reject(tx.error) }
    })
  } catch (e) {
    console.warn('Local cache unavailable:', e) // private browsing and full disks: carry on without it
    return undefined
  }
}
export const kv = {
  get: (k) => run('readonly', (s) => s.get(k)),
  set: (k, v) => run('readwrite', (s) => s.put(v, k)),
  clear: () => run('readwrite', (s) => s.clear()),
}
