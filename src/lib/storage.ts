import type { Turn } from './chat'

let database: Promise<IDBDatabase> | undefined
function open() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const req = indexedDB.open('moa-preview-v1', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('vault')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  return database
}
type Snapshot = { revision: number; items: Turn[] }
export async function vault(change?: (items: Turn[]) => Turn[], expected?: number): Promise<Snapshot> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('vault', change ? 'readwrite' : 'readonly')
    const store = tx.objectStore('vault')
    const get = store.get('me')
    let snapshot: Snapshot
    tx.oncomplete = () => resolve(snapshot)
    tx.onabort = () => reject(new Error('다른 창의 변경 또는 저장 공간을 확인해 주세요.'))
    get.onsuccess = () => {
      snapshot = get.result ?? { revision: 0, items: [] }
      if (change) {
        if (expected !== undefined && expected !== snapshot.revision) {
          tx.abort()
          return
        }
        try {
          snapshot = { revision: snapshot.revision + 1, items: change(snapshot.items) }
          store.put(snapshot, 'me')
        } catch {
          tx.abort()
        }
      }
    }
  })
}
