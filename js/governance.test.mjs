import assert from "node:assert/strict";
import test from "node:test";
import { isProposalOpen, tallyProposalVotes } from "./governance.mjs";

test("tallyProposalVotes counts for/against/abstain cleanly", () => {
  const tally = tallyProposalVotes({ u1: "for", u2: "for", u3: "against", u4: "abstain", bad: "x" });
  assert.equal(tally.total, 4);
  assert.equal(tally.for, 2);
  assert.equal(tally.forPercent, 50);
  assert.equal(tally.against, 1);
  assert.equal(tally.abstain, 1);
});

test("isProposalOpen checks status and deadline", () => {
  const now = 1_000_000;
  assert.equal(isProposalOpen({ status: "closed", closesAt: { toMillis: () => now + 5000 } }, now), false);
  assert.equal(isProposalOpen({ status: "open", closesAt: { toMillis: () => now - 5000 } }, now), false);
  assert.equal(isProposalOpen({ status: "open", closesAt: { toMillis: () => now + 5000 } }, now), true);
});
