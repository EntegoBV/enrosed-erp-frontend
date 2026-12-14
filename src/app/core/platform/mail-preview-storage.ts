/** Only encrypted, read-only Mail excerpts go into this database. Logout
 * also runs on ERP screens where the Mail bundle is not loaded. */
const DATABASE = 'enrosed-mail-previews-v1';
const STORE = 'excerpts';
const MAX_ENTRIES = 30;
const MAX_AGE = 7 * 86400 * 1000;
export let mailPreviewRevision = 0;

export async function forgetMailPreviews(): Promise<boolean> {
  mailPreviewRevision++;
  if (typeof indexedDB === 'undefined') return true;
  return new Promise<boolean>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(DATABASE);
      request.onsuccess = () => resolve(true);
      request.onerror = request.onblocked = () => resolve(false);
    } catch { resolve(false); }
  });
}

interface Entry {
  id:string;
  created:number;
  payload:ArrayBuffer;
}

/** One short transaction per operation, with no open handle between calls.
 * A clear during either the crypto operation or opening the DB wins. */
export async function storedMailPreview(id:string, revision:number, write?:ArrayBuffer | null): Promise<ArrayBuffer|null> {
  if (revision !== mailPreviewRevision || typeof indexedDB === 'undefined') return null;
  return new Promise<ArrayBuffer|null>((resolve) => {
    const open = indexedDB.open(DATABASE,1);
    open.onerror = open.onblocked = () => resolve(null);
    open.onupgradeneeded = () => {
      const store = open.result.createObjectStore(STORE,{keyPath:'id'});
      store.createIndex('byDate','created');
    };
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      if (revision !== mailPreviewRevision) { db.close(); resolve(null); return; }
      try {
        const tx = db.transaction(STORE,write === undefined ? 'readonly' : 'readwrite');
        const store = tx.objectStore(STORE);
        let result:ArrayBuffer|null = null;
        tx.oncomplete = () => { db.close(); resolve(revision === mailPreviewRevision ? result : null); };
        tx.onabort = tx.onerror = () => { db.close(); resolve(null); };
        if (write === undefined) {
          const get = store.get(id);
          get.onsuccess = () => {
            const row = get.result as Entry | undefined;
            if (row && row.created > Date.now() - MAX_AGE && row.created <= Date.now()) result = row.payload;
          };
        } else if (write === null) store.delete(id);
        else {
          store.put({id,created:Date.now(),payload:write} satisfies Entry);
          const scan = store.index('byDate').openKeyCursor(null,'prev');
          let count = 0;
          scan.onsuccess = () => {
            const item = scan.result;
            if (!item) return;
            if (++count > MAX_ENTRIES || Number(item.key) <= Date.now()-MAX_AGE) store.delete(item.primaryKey);
            item.continue();
          };
        }
      } catch { db.close(); resolve(null); }
    };
  });
}
