// DNS lookup for outbound connections. It refuses a name if any address isn't
// allowed, and returns only addresses it checked, so the connection can't go
// anywhere else.
import type { LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import { isPublicAddress } from "../policy/isPublicAddress.ts";
import { resolveIPv4 } from "./resolveIPv4.ts";
import type { LookupCallback } from "./types/LookupCallback.ts";
import type { Resolver } from "./types/Resolver.ts";

export class PublicAddressLookup {
  private readonly resolve: Resolver;
  private readonly addressAllowed: (address: string) => boolean;

  constructor(
    resolve: Resolver = resolveIPv4,
    addressAllowed: (address: string) => boolean = isPublicAddress,
  ) {
    this.resolve = resolve;
    this.addressAllowed = addressAllowed;
  }

  // In the shape of the lookup option of https.request.
  readonly lookup: LookupFunction = (hostname, options, callback) => {
    void this.answer(hostname, options.all === true, callback);
  };

  // The name's addresses, every one checked. Throws if there are none or if
  // any isn't allowed, so a name is refused rather than partly used.
  async addressesFor(hostname: string): Promise<[string, ...string[]]> {
    const [first, ...rest] = await this.resolve(hostname);
    if (first === undefined) throw new Error(`no address for ${hostname}`);
    const addresses: [string, ...string[]] = [first, ...rest];
    for (const address of addresses) {
      if (!this.addressAllowed(address)) {
        throw new Error(
          `${hostname} resolves to ${address}, which isn't public`,
        );
      }
    }
    return addresses;
  }

  private async answer(
    hostname: string,
    all: boolean,
    callback: LookupCallback,
  ): Promise<void> {
    let addresses: [string, ...string[]];
    try {
      addresses = await this.addressesFor(hostname);
    } catch (error) {
      callback(error as NodeJS.ErrnoException, "", 0);
      return;
    }
    if (!all) {
      callback(null, addresses[0], 4);
      return;
    }
    const answers: LookupAddress[] = [];
    for (const address of addresses) answers.push({ address, family: 4 });
    callback(null, answers);
  }
}
