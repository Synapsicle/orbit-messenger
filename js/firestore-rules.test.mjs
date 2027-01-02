import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
const app = await readFile(new URL("./app.js", import.meta.url), "utf8");
const compactRules = rules.replace(/\s+/g, " ");

function getRuleFunction(name) {
  const start = rules.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing Firestore rule function: ${name}`);
  const bodyStart = rules.indexOf("{", start);
  let depth = 0;

  for (let index = bodyStart; index < rules.length; index += 1) {
    if (rules[index] === "{") depth += 1;
    if (rules[index] === "}") {
      depth -= 1;
      if (depth === 0) return rules.slice(start, index + 1);
    }
  }

  assert.fail(`Unclosed Firestore rule function: ${name}`);
}

test("reaction rules permit only one picker emoji and the caller's own toggle", () => {
  const emojiList = app.match(/const QUICK_EMOJIS = \[([\s\S]*?)\];/);
  assert.ok(emojiList, "The app reaction picker should expose its allowed emojis");
  const emojis = [...emojiList[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const reactionRule = getRuleFunction("isValidReactionUpdate");

  assert.ok(emojis.length > 0);
  for (const emoji of emojis) {
    assert.ok(
      reactionRule.includes(`isValidReactionChangeForEmoji('${emoji}')`),
      `Firestore rules should allow the picker emoji ${emoji}`
    );
  }

  assert.match(getRuleFunction("isValidReactionList"), /toSet\(\)\.size\(\)\s*==\s*users\.size\(\)/);
  const toggleRule = getRuleFunction("isOnlyCurrentUserReactionToggle");
  assert.match(toggleRule, /addedUsers\.hasOnly\(\[request\.auth\.uid\]\)/);
  assert.match(toggleRule, /removedUsers\.hasOnly\(\[request\.auth\.uid\]\)/);
});

test("server pin updates require manageMessages while participant DM pins remain available", () => {
  assert.match(
    compactRules,
    /allow update: if isServerMember\(serverId\) && \(\(!isServerMuted\(serverId, request\.auth\.uid\) && isValidMessageUpdate\(\)\) \|\| \(hasServerPermission\(serverId, 'manageMessages'\) && isValidMessagePinUpdate\(\)\)\);/
  );
  assert.match(
    compactRules,
    /allow update: if isConversationParticipant\(conversationId\) && \(isValidMessageUpdate\(\) \|\| isValidMessagePinUpdate\(\)\);/
  );
  assert.doesNotMatch(getRuleFunction("isValidMessageUpdate"), /pinned/);
});

test("kicking a member can remove only that member's nickname", () => {
  assert.match(
    compactRules,
    /request\.resource\.data\.nicknames\.diff\(resource\.data\.nicknames\)\.removedKeys\(\)\s*\.hasOnly\(resource\.data\.roles\.diff\(request\.resource\.data\.roles\)\.removedKeys\(\)\)/
  );
});

test("pin and unpin controls are hidden from channel members without permission", () => {
  assert.match(
    app,
    /if \(viewMode !== "server" \|\| hasServerPermission\("manageMessages", activeServer\)\) \{\s*messageActions\.push\(/
  );
  assert.match(
    app,
    /if \(viewMode !== "server" \|\| hasServerPermission\("manageMessages", activeServer\)\) \{\s*head\.append\(who, unpin\)/
  );
});

test("default server uses implicit membership and blocks spoof, leave, kick, and delete", () => {
  const defaultFn = getRuleFunction("isDefaultServer");
  assert.match(defaultFn, /serverId\s*==\s*'L5cWgow0lmowGcZwUsNC'/);

  const memberFn = getRuleFunction("isServerMember");
  assert.match(memberFn, /isDefaultServer\(serverId\)/);

  assert.match(
    compactRules,
    /allow create: if isAuthenticated\(\) && !isDefaultServer\(serverId\) && request\.resource\.data\.get\('isDefault', false\) == false/
  );
  assert.match(
    compactRules,
    /allow delete: if isAuthenticated\(\) && !isDefaultServer\(serverId\) && resource\.data\.ownerId == request\.auth\.uid;/
  );
  assert.match(compactRules, /areImmutableFieldsUnchanged\(\['ownerId', 'createdAt', 'defaultChannelId', 'isDefault'\]\)/);
  assert.match(compactRules, /\(!isDefaultServer\(serverId\) && hasServerPermissionData\(serverId, resource\.data, 'manageMembers'\)/);
  assert.match(compactRules, /\(!isDefaultServer\(serverId\) && request\.auth\.uid in resource\.data\.memberIds && request\.auth\.uid != resource\.data\.ownerId/);
});

test("read-only channels restrict message creation and preview updates to manageMessages staff", () => {
  const postFn = getRuleFunction("canPostInChannel");
  assert.match(postFn, /channelData\.get\('readOnly', false\) != true/);
  assert.match(postFn, /hasServerPermission\(serverId, 'manageMessages'\)/);

  assert.match(
    compactRules,
    /exists\(channelPath\(serverId, channelId\)\) && canPostInChannel\(serverId, channelId\)/
  );
  assert.match(
    compactRules,
    /resource\.data\.get\('readOnly', false\) != true \|\| hasServerPermission\(serverId, 'manageMessages'\)/
  );
});

test("default server allows owner to assign/change/remove roles for implicit members and honors their permissions", () => {
  const permFn = getRuleFunction("hasServerPermissionData");
  assert.match(permFn, /\(isDefaultServer\(serverId\) \|\| request\.auth\.uid in srv\.memberIds\)/);

  const adminFn = getRuleFunction("isServerAdminOrOwnerData");
  assert.match(adminFn, /\(isDefaultServer\(serverId\) \|\| request\.auth\.uid in srv\.memberIds\)/);

  assert.match(
    compactRules,
    /\(isDefaultServer\(serverId\) && request\.resource\.data\.roles\.diff\(resource\.data\.roles\)\.affectedKeys\(\)\.size\(\) == 1/
  );
});

test("moderation rules cover mutes, reports, auditLog, and channel slowmode", () => {
  assert.match(getRuleFunction("isServerMuted"), /serverMutePath\(serverId, uid\)/);
  assert.match(getRuleFunction("passesChannelSlowmode"), /channelCooldownPath\(serverId, channelId, request\.auth\.uid\)/);
  assert.match(getRuleFunction("canPostInChannel"), /!isServerMuted\(serverId, request\.auth\.uid\)/);
  assert.match(compactRules, /match \/mutes\/\{uid\}/);
  assert.match(compactRules, /match \/reports\/\{reportId\}/);
  assert.match(compactRules, /match \/auditLog\/\{entryId\}/);
  assert.match(compactRules, /match \/cooldowns\/\{uid\}/);
  assert.match(compactRules, /allow update, delete: if false;/);
});

test("voiceSignals rules restrict mesh signaling to voice channels and participants", () => {
  const signalFn = getRuleFunction("isValidVoiceSignal");
  assert.match(signalFn, /isValidSdp\(data\.sdp, 'offer'\)/);
  assert.match(signalFn, /isValidSdp\(data\.sdp, 'answer'\)/);
  assert.match(signalFn, /isValidIceCandidate\(data\.candidate\)/);
  assert.match(compactRules, /match \/voiceSignals\/\{signalId\}/);
  assert.match(compactRules, /data\.type == 'voice'/);
});

test("Orbit 2.0 Milestone 1 rules cover following, publicCommunities, and social feed", () => {
  assert.match(getRuleFunction("isValidUser"), /interests/);
  assert.match(getRuleFunction("isValidUser"), /backgroundURL/);
  assert.match(getRuleFunction("isValidUser"), /profileLayout/);
  assert.match(compactRules, /match \/following\/\{targetId\}/);
  assert.match(compactRules, /match \/followers\/\{followerId\}/);

  const pubFn = getRuleFunction("isValidPublicCommunity");
  assert.match(pubFn, /data\.category in \[\s*'General'/);
  assert.match(compactRules, /match \/publicCommunities\/\{serverId\}/);

  const postFn = getRuleFunction("isValidPost");
  assert.match(postFn, /data\.visibility in \['public', 'followers'\]/);
  assert.match(getRuleFunction("canReadPost"), /followers/);
  assert.match(compactRules, /match \/posts\/\{postId\}/);
  assert.match(compactRules, /match \/comments\/\{commentId\}/);
  assert.match(compactRules, /match \/reactions\/\{uid\}/);
});

test("Orbit 2.0 Milestone 2 rules cover progression, endorsements, and dashboard config", () => {
  assert.match(compactRules, /match \/progression\/\{uid\}/);
  assert.match(compactRules, /duration\.value\(45, 's'\)/);
  assert.match(compactRules, /match \/endorsements\/\{endorsementId\}/);
  assert.match(compactRules, /endorsementId == request\.auth\.uid \+ '_' \+ request\.resource\.data\.toUid/);
  assert.match(compactRules, /match \/config\/\{docId\}/);
  assert.match(compactRules, /docId == 'dashboard'/);
});

test("Orbit 2.0 Milestone 3 rules cover challenges, events, forums, and polls", () => {
  assert.match(compactRules, /match \/challenges\/\{challengeId\}/);
  assert.match(compactRules, /match \/events\/\{eventId\}/);
  assert.match(compactRules, /match \/forums\/\{threadId\}/);
  assert.match(compactRules, /match \/replies\/\{replyId\}/);
  assert.match(compactRules, /match \/polls\/\{pollId\}/);
});

test("Orbit 2.0 Milestones 4-6 rules cover showcases, moments, economy, proposals, and applications", () => {
  assert.match(compactRules, /match \/showcases\/\{projectId\}/);
  assert.match(compactRules, /match \/moments\/\{momentId\}/);
  assert.match(compactRules, /match \/economy\/\{uid\}/);
  assert.match(compactRules, /match \/shopItems\/\{itemId\}/);
  assert.match(compactRules, /match \/proposals\/\{proposalId\}/);
  assert.match(compactRules, /match \/applications\/\{appId\}/);
});
