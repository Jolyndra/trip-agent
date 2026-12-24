// Keep the existing array format. A snapshot belongs to the tab's actual trip object.
function createTripStore(storage, locks) {
  const key = 'trip-agent-v1';
  const snapshots = new WeakMap();

  function read() {
    const list = JSON.parse((storage || localStorage).getItem(key) || '[]');
    if (!Array.isArray(list)) throw new Error('行程存储格式错误');
    for (const trip of list) snapshots.set(trip, JSON.stringify(trip));
    return list;
  }

  async function write(trip, previous = trip, promote = true) {
    // Capture the user's edit before waiting for another tab's write.
    const serialized = JSON.stringify(trip);
    const commit = () => {
      const list = read();
      const index = list.findIndex(item => item.id === trip.id);
      const conflict = previous === null
        ? index !== -1
        : index === -1 || snapshots.get(previous) !== snapshots.get(list[index]);
      if (conflict) {
        throw new Error('其他标签页已更新或移除此行程，本次修改未保存，请核对最新版本');
      }
      const updated = JSON.parse(serialized);
      if (index !== -1) list.splice(index, 1);
      list.splice(promote ? 0 : index, 0, updated);
      const next = list.slice(0, 30);
      (storage || localStorage).setItem(key, JSON.stringify(next));
      snapshots.set(trip, serialized);
      snapshots.set(updated, serialized);
      return next;
    };
    // A synchronous re-read also protects sequential writes in older browsers.
    return locks ? locks.request(key, commit) : commit();
  }
  return {read, write};
}

if (typeof module !== 'undefined') module.exports = {createTripStore};
