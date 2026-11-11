import { readFileSync } from "node:fs";
import { errorMessage } from "../log/errorMessage.ts";

export function readUpstreamKey(path: string): string {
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
