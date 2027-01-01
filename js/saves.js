// One checkpoint per geology mod. A failed write must never make Resume
// offer an older lineage. Game.save() and Game.load() own the snapshots.
export class SaveSlot {
  #pending = null;
  constructor(key, storage = () => localStorage) {
    this.key = key;
    this.storage = storage;
  }
  get temporary() { return this.#pending !== null; }
  write(snapshot) {
    this.#pending = snapshot;
    try {
      this.storage().setItem(this.key, JSON.stringify(snapshot));
      this.#pending = null;
    } catch { /* The next autosave will retry with the newest snapshot. */ }
  }
  read() {
    if (this.temporary) return { data: this.#pending, temporary: true };
    let raw;
    try { raw = this.storage().getItem(this.key); }
    catch { return { temporary: true }; }
    if (raw === null) return {};
    try {
      const data = JSON.parse(raw);
      // The title reads only the summary. Game.load validates the contents.
      if (typeof data?.name === 'string' && Number.isSafeInteger(data.gen) && data.gen > 0 && data.planet)
        return { data };
    } catch { /* Leave the unreadable entry intact. */ }
    return { invalid: true };
  }
}
