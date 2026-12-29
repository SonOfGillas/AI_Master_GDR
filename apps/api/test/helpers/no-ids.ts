// In every test of both games: no id of a person may reach a model (match/registry.ts). The match replaces one that
// does with the name, and says so with a warning: here the warning is a failure.
import { afterEach } from "vitest";

const leaks: string[] = [];
const warn = console.warn;
console.warn = (...args: unknown[]) => {
  if (String(args[0]).startsWith("id_leak")) leaks.push(String(args[0]));
  else warn(...args);
};
/** For the test that lets one through on purpose. */
export const takeLeaks = () => leaks.splice(0);

afterEach(() => {
  const found = takeLeaks();
  if (found.length) throw new Error(`ID di persone in un prompt: ${[...new Set(found)].join("; ")}`);
});
