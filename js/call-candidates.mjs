export function createCandidateBuffer(sendCandidate, ready = false) {
  let canSend = ready;
  const pending = [];

  return {
    add(candidate) {
      if (!canSend) {
        pending.push(candidate);
        return Promise.resolve();
      }
      return Promise.resolve().then(() => sendCandidate(candidate));
    },
    async flush() {
      canSend = true;
      const candidates = pending.splice(0);
      await Promise.all(candidates.map(candidate => sendCandidate(candidate)));
    },
    clear() {
      pending.length = 0;
      canSend = false;
    }
  };
}
