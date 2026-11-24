# logger

The logger egress and the gateway write through, `ltd-logger`. It has no dependencies, so no outside publisher's code sees the requests' headers and bodies it logs ([`egress/README.md`](../egress/README.md), "Code").

## What's in it

`StreamLogger` writes each record in the background to its destinations, each with its own level and formatter: `formatConsoleLine` writes text, with only the fields that are strings, numbers or booleans, and `formatJsonLine` writes JSON in pino's layout. It knows no field names: `toLoggable` turns the fields into plain data, describing errors and marking cycles, then the program's `sanitizeFields`, such as one built on `redactKeys`, makes them safe to log.

A failed write crashes the process. More than `maxQueuedBytes` waiting for one destination, such as when Docker stops reading stdout, makes the next logging call throw; each program sets it to suit its longest lines and its memory. `process.exit` drops queued lines, so await `flush()` before it.

Code types its logger as `Logger`, from `types/Logger.ts`, which has only the six level methods. Only `main.ts` builds a `StreamLogger`, and other packages' unit tests pass a stand-in with a mock function for each level, such as the gateway's `src/log/Logger.mock.ts`.

## Using it

A package lists `"ltd-logger": "workspace:*"` in its `dependencies` and imports a file under `src/` by its path, without the extension, such as `ltd-logger/StreamLogger` or `ltd-logger/types/Logger`. Its build writes JavaScript and declarations to `dist/`. Node runs the JavaScript, since it won't strip types under `node_modules`, where an image's `pnpm deploy` puts the package, and tsc and editors read the declarations, through the `types` condition in `package.json`, so they check against the same build Node runs. The declaration maps lead an editor to the source.

So the logger is built before anything uses it: egress's and the gateway's `start`, `check` and `build` scripts and egress's `test:integration` build it first, and the images build it before `pnpm deploy`, which copies `dist/`. Unit tests don't need it built. After changing it, an editor sees the change once `pnpm --filter ltd-logger build` has run.
