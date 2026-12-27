export function canUpdateFriendRequest(request, uid, status) {
  return Boolean(
    request &&
      request.status === "pending" &&
      ["accepted", "declined", "cancelled"].includes(status) &&
      (status === "cancelled" ? request.fromUid === uid : request.toUid === uid)
  );
}
