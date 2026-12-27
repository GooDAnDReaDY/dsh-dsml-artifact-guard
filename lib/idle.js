export async function* withIdleTicks(source, maxHoldMs) {
  const limit = Number(maxHoldMs);
  if (!Number.isFinite(limit) || limit <= 0) {
    yield* source;
    return;
  }
  const iterator = source[Symbol.asyncIterator]();
  let pending = null;
  let timer = null;
  try {
    while (true) {
      if (!pending) pending = iterator.next();
      const outcome = await new Promise((resolve) => {
        timer = setTimeout(() => resolve({ kind: 'idle' }), limit);
        pending.then(
          (result) => {
            clearTimeout(timer);
            timer = null;
            resolve({ kind: 'chunk', result });
          },
          (error) => {
            clearTimeout(timer);
            timer = null;
            resolve({ kind: 'error', error });
          },
        );
      });
      if (outcome.kind === 'idle') {
        yield { type: '__idle__' };
        continue;
      }
      if (outcome.kind === 'error') throw outcome.error;
      pending = null;
      if (outcome.result.done) break;
      yield outcome.result.value;
    }
  } finally {
    if (timer) clearTimeout(timer);
    if (typeof iterator.return === 'function') {
      Promise.resolve(iterator.return()).catch((error) => { void error; });
    }
  }
}
