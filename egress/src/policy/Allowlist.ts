// What the proxy allows: exact hosts, each with rules of methods and an
// optional path pattern, from allowlist.json.
import { isIP } from "node:net";
import type { RequestFacts } from "./types/RequestFacts.ts";
import type { Rule } from "./types/Rule.ts";

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

// Lowercase dot-separated labels, at least two, with no trailing dot.
const HOSTNAME =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export class Allowlist {
  private readonly rules = new Map<string, readonly Rule[]>();

  // Parses allowlist.json. Anything unexpected throws, so a bad file stops
  // the proxy rather than loosening it.
  constructor(json: string) {
    const data: unknown = JSON.parse(json);
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      throw new Error("the allowlist must be an object");
    }
    for (const [host, hostRules] of Object.entries(data)) {
      if (!HOSTNAME.test(host) || isIP(host) !== 0) {
        throw new Error(
          `${JSON.stringify(host)} is not an exact, lowercase hostname`,
        );
      }
      if (!Array.isArray(hostRules) || hostRules.length === 0) {
        throw new Error(`${host}: rules must be a non-empty list`);
      }
      const parsed: Rule[] = [];
      for (const rule of hostRules)
        parsed.push(Allowlist.parseRule(host, rule));
      this.rules.set(host, parsed);
    }
    if (this.rules.size === 0) throw new Error("the allowlist is empty");
  }

  get hosts(): string[] {
    return [...this.rules.keys()];
  }

  // Why a CONNECT is refused, or null to open the tunnel. It runs before any
  // DNS lookup, so a refused name never reaches a resolver.
  connectRefusal(host: string, port: string): string | null {
    if (port !== "443") return "port not allowed";
    if (!this.rules.has(host)) return "host not allowed";
    return null;
  }

  // Why a request inside a tunnel is refused, or null to send it. The
  // CONNECT target, the SNI and the Host header must all name the same
  // allowed host, since a CDN picks the site from the last two.
  requestRefusal(request: RequestFacts): string | null {
    const rules = this.rules.get(request.tunnel);
    if (rules === undefined) return "not in an allowed tunnel";
    if (request.sni !== request.tunnel) return "SNI doesn't match the tunnel";
    // A server routes "GET https://other.example/" by the URL, not the Host
    // header, and "*" names no path at all.
    if (!request.target.startsWith("/"))
      return "request line must be a plain path";
    const [host, ...otherHosts] = request.hostHeaders;
    if (host === undefined || otherHosts.length > 0)
      return "needs exactly one Host header";
    if (Allowlist.hostWithoutPort(host) !== request.tunnel) {
      return "Host doesn't match the tunnel";
    }
    if (request.upgrade) return "upgrades not allowed";
    if (!Allowlist.ruleAllows(rules, request.method, request.target)) {
      return "method or path not allowed";
    }
    return null;
  }

  private static parseRule(host: string, rule: unknown): Rule {
    if (typeof rule !== "object" || rule === null || Array.isArray(rule)) {
      throw new Error(`${host}: each rule must be an object`);
    }
    const { methods, path, ...rest } = rule as Record<string, unknown>;
    if (Object.keys(rest).length > 0) {
      throw new Error(`${host}: a rule has only methods and path`);
    }
    if (!Array.isArray(methods) || methods.length === 0) {
      throw new Error(`${host}: methods must be a non-empty list`);
    }
    for (const method of methods) {
      if (!METHODS.includes(method)) {
        throw new Error(
          `${host}: ${JSON.stringify(method)} isn't one of ${METHODS.join(", ")}`,
        );
      }
    }
    if (path === undefined) return { methods: new Set(methods), path: null };
    if (typeof path !== "string" || !path.startsWith("/")) {
      throw new Error(`${host}: path must be a pattern starting with /`);
    }
    // Anchored at both ends, so the pattern has to match the whole target.
    return { methods: new Set(methods), path: new RegExp(`^(?:${path})$`) };
  }

  private static ruleAllows(
    rules: readonly Rule[],
    method: string,
    target: string,
  ): boolean {
    for (const rule of rules) {
      if (
        rule.methods.has(method) &&
        (rule.path === null || rule.path.test(target))
      ) {
        return true;
      }
    }
    return false;
  }

  // The Host header's name, lowercased. Only :443 is dropped, so any other
  // port leaves a name that matches nothing.
  private static hostWithoutPort(host: string): string {
    const lower = host.toLowerCase();
    return lower.endsWith(":443") ? lower.slice(0, -":443".length) : lower;
  }
}
