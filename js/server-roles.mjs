export const SERVER_ROLE_PERMISSIONS = Object.freeze([
  { id: "manageServer", label: "Manage server details and invites" },
  { id: "manageChannels", label: "Manage channels" },
  { id: "manageMembers", label: "Remove members" },
  { id: "manageMessages", label: "Moderate messages" }
]);

const permissionIds = new Set(SERVER_ROLE_PERMISSIONS.map(permission => permission.id));

export function normalizeServerRoleInput({ name, color, permissions }) {
  const cleanName = String(name || "").trim().slice(0, 24);
  if (cleanName.length < 2) throw new Error("Role names must be at least 2 characters.");
  const cleanColor = /^#[0-9a-f]{6}$/i.test(color) ? color : "#5865f2";
  const cleanPermissions = [...new Set(Array.isArray(permissions) ? permissions : [])]
    .filter(permission => permissionIds.has(permission));
  return { name: cleanName, color: cleanColor, permissions: cleanPermissions };
}
