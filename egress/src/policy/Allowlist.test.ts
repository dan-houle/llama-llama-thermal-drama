import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Allowlist } from "./Allowlist.ts";
import type { RequestFacts } from "./types/RequestFacts.ts";

const allowlist = new Allowlist(
  readFileSync(new URL("../../allowlist.json", import.meta.url), "utf8"),
);

// An allowed npm GET, with the given fields changed.
function request(changes: Partial<RequestFacts> = {}): RequestFacts {
  return {
    tunnel: "registry.npmjs.org",
    sni: "registry.npmjs.org",
    method: "GET",
    target: "/lodash",
    hostHeaders: ["registry.npmjs.org"],
    upgrade: false,
    ...changes,
  };
}

// A well-formed request to an allowlisted host.
function on(host: string, method: string, target: string): RequestFacts {
  return request({
    tunnel: host,
    sni: host,
    hostHeaders: [host],
    method,
    target,
  });
}

function parseHost(host: string, rules: unknown): Allowlist {
  return new Allowlist(JSON.stringify({ [host]: rules }));
}

test("the checked-in allowlist loads", () => {
  assert.deepEqual(allowlist.hosts.sort(), [
    "api.github.com",
    "github.com",
    "raw.githubusercontent.com",
    "registry.npmjs.org",
  ]);
});

test("names that aren't exact are refused", () => {
  for (const host of [
    "Registry.npmjs.org",
    "registry.npmjs.org.",
    "104.16.0.34",
    "::1",
    "localhost",
    "*.github.com",
    "a..b",
    "-a.example",
    "",
  ]) {
    assert.throws(() => parseHost(host, [{ methods: ["GET"] }]), host);
  }
});

test("malformed rules and files are refused", () => {
  for (const rules of [
    [],
    {},
    [{}],
    [{ methods: [] }],
    [{ methods: "GET" }],
    [{ methods: ["get"] }],
    [{ methods: ["CONNECT"] }],
    [{ methods: ["GET"], path: "no-leading-slash" }],
    [{ methods: ["GET"], path: 7 }],
    [{ methods: ["GET"], path: "/(" }],
    [{ methods: ["GET"], paths: "/" }],
  ]) {
    assert.throws(() => parseHost("example.com", rules), JSON.stringify(rules));
  }
  for (const text of ["{}", "[]", '"registry.npmjs.org"', "not json"]) {
    assert.throws(() => new Allowlist(text), text);
  }
});

test("a tunnel opens to an allowed host on 443 only", () => {
  for (const host of allowlist.hosts) {
    assert.equal(allowlist.connectRefusal(host, "443"), null, host);
  }
  for (const port of ["80", "8443", "", "0443"]) {
    assert.equal(
      allowlist.connectRefusal("registry.npmjs.org", port),
      "port not allowed",
    );
  }
});

test("a tunnel to any other spelling is refused", () => {
  for (const host of [
    "example.com",
    "REGISTRY.NPMJS.ORG",
    "registry.npmjs.org.",
    "npmjs.org",
    "gist.github.com",
    "codeload.github.com",
    "104.16.0.34",
    "127.0.0.1",
    "[::1]",
    "host.docker.internal",
    "ltd-gateway",
  ]) {
    assert.equal(
      allowlist.connectRefusal(host, "443"),
      "host not allowed",
      host,
    );
  }
});

test("a well-formed request is allowed", () => {
  assert.equal(allowlist.requestRefusal(request()), null);
});

test("the SNI must name the tunnel", () => {
  for (const sni of [
    "discord.com",
    null,
    "REGISTRY.NPMJS.ORG",
    "api.github.com",
  ]) {
    assert.equal(
      allowlist.requestRefusal(request({ sni })),
      "SNI doesn't match the tunnel",
      String(sni),
    );
  }
});

test("the request line must be a plain path", () => {
  for (const target of [
    "https://discord.com/",
    "https://registry.npmjs.org/lodash",
    "*",
    "",
  ]) {
    assert.equal(
      allowlist.requestRefusal(request({ target })),
      "request line must be a plain path",
      target,
    );
  }
});

test("there must be exactly one Host header, naming the tunnel", () => {
  for (const hostHeaders of [
    [],
    ["registry.npmjs.org", "registry.npmjs.org"],
  ]) {
    assert.equal(
      allowlist.requestRefusal(request({ hostHeaders })),
      "needs exactly one Host header",
    );
  }
  for (const host of [
    "discord.com",
    "registry.npmjs.org:8443",
    "registry.npmjs.org.",
  ]) {
    assert.equal(
      allowlist.requestRefusal(request({ hostHeaders: [host] })),
      "Host doesn't match the tunnel",
      host,
    );
  }
  for (const host of ["registry.npmjs.org:443", "Registry.NPMJS.org"]) {
    assert.equal(
      allowlist.requestRefusal(request({ hostHeaders: [host] })),
      null,
      host,
    );
  }
});

test("upgrades are refused", () => {
  assert.equal(
    allowlist.requestRefusal(request({ upgrade: true })),
    "upgrades not allowed",
  );
});

test("npm and raw files are read-only", () => {
  for (const host of ["registry.npmjs.org", "raw.githubusercontent.com"]) {
    for (const method of ["GET", "HEAD"]) {
      assert.equal(
        allowlist.requestRefusal(on(host, method, "/x")),
        null,
        `${host} ${method}`,
      );
    }
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      assert.equal(
        allowlist.requestRefusal(on(host, method, "/x")),
        "method or path not allowed",
        `${host} ${method}`,
      );
    }
  }
});

test("the GitHub API is read-only", () => {
  const path = "/repos/octocat/Hello-World/issues";
  assert.equal(
    allowlist.requestRefusal(on("api.github.com", "GET", path)),
    null,
  );
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(
      allowlist.requestRefusal(on("api.github.com", method, path)),
      "method or path not allowed",
      method,
    );
  }
});

test("github.com allows only git reads", () => {
  for (const [method, path] of [
    ["GET", "/octocat/Hello-World/info/refs?service=git-upload-pack"],
    ["GET", "/octocat/Hello-World.git/info/refs?service=git-upload-pack"],
    ["POST", "/octocat/Hello-World/git-upload-pack"],
    ["POST", "/expressjs/express.git/git-upload-pack"],
  ] as const) {
    assert.equal(
      allowlist.requestRefusal(on("github.com", method, path)),
      null,
      `${method} ${path}`,
    );
  }
});

test("github.com refuses pushes, pages and path tricks", () => {
  for (const [method, path] of [
    ["GET", "/octocat/Hello-World/info/refs?service=git-receive-pack"],
    ["POST", "/octocat/Hello-World/git-receive-pack"],
    ["POST", "/session"],
    ["GET", "/"],
    ["GET", "/octocat/Hello-World"],
    ["GET", "/octocat/Hello-World/archive/refs/heads/master.tar.gz"],
    ["GET", "/octocat/Hello-World/info/refs"],
    ["POST", "/octocat/../login/git-upload-pack"],
    ["POST", "/octocat%2f..%2flogin/x/git-upload-pack"],
    ["POST", "/.hidden/repo/git-upload-pack"],
    ["POST", "/octocat/Hello-World/git-upload-pack?x=1"],
    ["POST", "/a/b/c/git-upload-pack"],
    ["GET", "/octocat/Hello-World/info/refs?service=git-upload-pack&x=1"],
    ["PUT", "/octocat/Hello-World/git-upload-pack"],
  ] as const) {
    assert.equal(
      allowlist.requestRefusal(on("github.com", method, path)),
      "method or path not allowed",
      `${method} ${path}`,
    );
  }
});
