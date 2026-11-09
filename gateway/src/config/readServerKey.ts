import { readFileSync } from "node:fs";
import { errorMessage } from "../log/errorMessage.ts";

// llama-server's key, read once at startup. It only ever goes in the headers
// of an upstream request, never in a record.
export function readServerKey(path: string): string {
  let key: string;
  try {
    key = readFileSync(path, "utf8").trim();
  } catch (err) {
    throw new Error(`cannot read ${path}: ${errorMessage(err)}`, {
      cause: err,
    });
  }
  if (key === "") throw new Error(`${path} is empty`);
  return key;
}
