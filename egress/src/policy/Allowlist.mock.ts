// The checked-in allowlist for tests, optionally with a bug in one of its
// checks, to show that a check that throws refuses.
import { readFileSync } from "node:fs";
import { Allowlist } from "./Allowlist.ts";
import type { RequestFacts } from "./types/RequestFacts.ts";

const CHECKED_IN = new URL("../../allowlist.json", import.meta.url);

export class MockAllowlist extends Allowlist {
  private readonly failsOn: "connect" | "request" | null;

  constructor(failsOn: "connect" | "request" | null = null) {
    super(readFileSync(CHECKED_IN, "utf8"));
    this.failsOn = failsOn;
  }

  override connectRefusal(host: string, port: string): string | null {
    if (this.failsOn === "connect") throw new Error("boom");
    return super.connectRefusal(host, port);
  }

  override requestRefusal(request: RequestFacts): string | null {
    if (this.failsOn === "request") throw new Error("boom");
    return super.requestRefusal(request);
  }
}
