/** Accept only same-origin paths ("/x"), never "//host" or "/\host". */
export function safeNext(next: unknown): string {
  if (typeof next === "string" && /^\/(?![/\\])/.test(next)) return next;
  return "/workspaces";
}
