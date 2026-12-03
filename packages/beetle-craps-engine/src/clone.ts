/** Deep clone of plain JSON data (no DOM/Node dependency). */
export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
