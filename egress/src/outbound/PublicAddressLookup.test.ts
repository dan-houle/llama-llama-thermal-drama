import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolvesToNothing,
  resolvesToPublic,
  resolvesToPublicAndPrivate,
} from "./resolveIPv4.mock.ts";
import { PublicAddressLookup } from "./PublicAddressLookup.ts";

test("a name whose addresses are all public resolves to them", async () => {
  const lookup = new PublicAddressLookup(resolvesToPublic);
  assert.deepEqual(await lookup.addressesFor("registry.npmjs.org"), [
    "104.16.4.34",
    "104.16.5.34",
  ]);
});

test("a name with any address that isn't public is refused", async () => {
  const lookup = new PublicAddressLookup(resolvesToPublicAndPrivate);
  await assert.rejects(
    lookup.addressesFor("registry.npmjs.org"),
    /10\.1\.2\.3, which isn't public/,
  );
});

test("a name with no address is refused", async () => {
  const lookup = new PublicAddressLookup(resolvesToNothing);
  await assert.rejects(lookup.addressesFor("registry.npmjs.org"), /no address/);
});
