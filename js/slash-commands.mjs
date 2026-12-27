// Client-side slash commands for Orbit Messenger (Spark-plan friendly, zero backend).

export const SLASH_COMMANDS = [
  { name: "/shrug", usage: "/shrug [message]", description: "Append ¯\\_(ツ)_/¯ to your message" },
  { name: "/tableflip", usage: "/tableflip [message]", description: "Append (╯°□°)╯︵ ┻━┻" },
  { name: "/unflip", usage: "/unflip [message]", description: "Append ┬─┬ノ( º _ ºノ)" },
  { name: "/me", usage: "/me <action>", description: "Send an italicized action message" },
  { name: "/roll", usage: "/roll [max]", description: "Roll a random number (default 1–100)" },
  { name: "/flip", usage: "/flip", description: "Flip a coin (Heads or Tails)" },
  { name: "/nick", usage: "/nick <name>", description: "Change your nickname in the current server" },
  { name: "/help", usage: "/help", description: "Show available slash commands" }
];

/**
 * Parses a raw composer string for a leading slash command.
 * Returns null if the message is not a slash command.
 * Otherwise returns:
 *   - { type: "message", text }
 *   - { type: "nick", nickname }
 *   - { type: "help" }
 *   - { type: "error", message }
 */
export function parseSlashCommand(rawText, { random = Math.random } = {}) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed.startsWith("/")) return null;

  const spaceIdx = trimmed.indexOf(" ");
  const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const arg = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim();

  switch (cmd) {
    case "/shrug":
      return { type: "message", text: arg ? `${arg} ¯\\_(ツ)_/¯` : "¯\\_(ツ)_/¯" };
    case "/tableflip":
      return { type: "message", text: arg ? `${arg} (╯°□°)╯︵ ┻━┻` : "(╯°□°)╯︵ ┻━┻" };
    case "/unflip":
      return { type: "message", text: arg ? `${arg} ┬─┬ノ( º _ ºノ)` : "┬─┬ノ( º _ ºノ)" };
    case "/me":
      if (!arg) return { type: "error", message: "Usage: /me <action>" };
      return { type: "message", text: `*${arg}*` };
    case "/roll": {
      const max = arg ? Number.parseInt(arg, 10) : 100;
      if (!Number.isInteger(max) || max < 2 || max > 1_000_000) {
        return { type: "error", message: "Usage: /roll [2–1000000]" };
      }
      const value = Math.floor(random() * max) + 1;
      return { type: "message", text: `🎲 Rolled **${value}** (1–${max})` };
    }
    case "/flip":
      return { type: "message", text: `🪙 Coinflip: **${random() < 0.5 ? "Heads" : "Tails"}**` };
    case "/nick":
      if (!arg) return { type: "error", message: "Usage: /nick <name>" };
      return { type: "nick", nickname: arg.slice(0, 32) };
    case "/help":
      return { type: "help" };
    default:
      return null;
  }
}
