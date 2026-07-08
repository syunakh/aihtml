// In-memory stand-in for the chrome.storage.local contract GenerationCache uses.
export function memoryStorage() {
  const data = {};
  return {
    data,
    async get(k) { return { [k]: data[k] }; },
    async set(o) { Object.assign(data, o); },
    async remove(keys) { for (const k of keys) delete data[k]; },
  };
}
