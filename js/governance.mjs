export const PROPOSAL_CHOICES = ["for", "against", "abstain"];

export function tallyProposalVotes(votes = {}) {
  const counts = { for: 0, against: 0, abstain: 0 };
  for (const choice of Object.values(votes || {})) {
    if (choice in counts) counts[choice] += 1;
  }
  const total = counts.for + counts.against + counts.abstain;
  const pct = n => (total > 0 ? Math.round((n / total) * 100) : 0);
  return {
    total,
    for: counts.for,
    against: counts.against,
    abstain: counts.abstain,
    forPercent: pct(counts.for),
    againstPercent: pct(counts.against),
    abstainPercent: pct(counts.abstain)
  };
}

export function isProposalOpen(proposal, nowMs = Date.now()) {
  if (!proposal || proposal.status !== "open") return false;
  const closesMs = proposal.closesAt?.toMillis?.() || 0;
  return !closesMs || closesMs > nowMs;
}
