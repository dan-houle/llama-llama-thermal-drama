# TypeScript packages

How the TypeScript packages here are written. Each is a pnpm workspace package: `egress` and `gateway`, which Node runs directly and whose images run the compiled JavaScript, and `logger`, which both import.

## Layout

- Code and tests live in `src/`. In `egress`, that's a folder per feature or component, such as `src/policy/` or `src/tunnel/`.
- In `gateway`, the top folders other than `config/`, `log/` and `util/` are layers. Each has a folder per feature where it helps, and imports only from the layers before it here:
  - `core/`: pure functions and the data they use, with no Hono, I/O or logging. A refusal is a returned value, such as `isKnownHost`'s `false`, so a test checks it without Hono.
  - `upstream/`: requests to `llama-server` over `node:http`, with their outcome logged, and no Hono.
  - `handlers/`: Hono middleware, and functions that map a request to `core/` and `upstream/` and their results to an answer. A middleware is a `function` of `(c: Context<GatewayEnv>, next: Next)`.
  - `app/`: the Hono app: its app-wide middleware, its error handler, and its routes. A group of routes is a Hono app of its own, mounted with `app.route()`, with the checks its routes share as middleware on the group. Each route's last handler is an arrow function written after the route's validator, so Hono infers what `c.req.valid()` gives, and it calls a function from `handlers/` with plain values.
- `logger` is imported as `ltd-logger/` and the path of a file under its `src/`, without the extension, such as `ltd-logger/types/Logger`, with no index file. Its `package.json` points Node at the JavaScript and tsc at the declarations its build writes to `dist/`, so types match what runs; Node won't strip types under `node_modules`, where an image's `pnpm deploy` puts it. So the `start`, `check` and `build` scripts and egress's `test:integration` build it first, and an editor sees a change to it once it's rebuilt.
- The entry point is `src/main.ts`. It reads the configuration, builds the objects and starts them. Nothing else reads `process.env`.
- Tools that run before the program live in `tools/`, each in a folder named after its `package.json` script, with its entry point in `main.ts`, such as egress's `tools/generate-allowlist-json/`. They run from source: `check` type-checks them with `tools/tsconfig.json`, and `pnpm build` leaves them out.
- Configuration lives in `src/config/`: the defaults in `defaults.ts`, and a pure function that reads environment variables over them and checks them. In `gateway`, `resolveConfig(env)` checks them against `ConfigSchema.ts` and throws on the first invalid variable, naming it but not its value. A value someone might tune belongs there. A fixed rule, such as which paths access control allows, stays with the code it defines.
- Each file holds one class or one exported function, plus any local helpers only it uses.
- Class files are named after the class, in PascalCase, and function files after the function (`rejectUnknownHosts.ts`).
- Types and interfaces live in a `types/` folder beside the code that owns them, one per file, named after the type.
- In `gateway`, a TypeBox schema and the type derived from it share a file, in a `schemas/` folder in `core/`, beside the code that uses it. The smaller schemas it's built from may share the file too.

## Classes and functions

- A small stateless decision or transformation is a pure function: plain values in, plain values out, so a test needs no network or file system.
- Other stateless steps, such as sending an error response or reading a file, are functions too, side effects and all.
- Keep a single async operation as a function when it reads top to bottom, in the order things happen. Local mutable state and short callbacks can stay inside it when their role is clear. In `egress`, `sendToSite` remains a function: its timeout flag and byte counter belong to one request's forwarding operation. A closure or mutable variable alone isn't a reason to introduce a class.
- Use a class when named operations or event handlers coordinate mutable state or resources, and grouping them makes ownership and lifecycle easier to follow. It needn't outlive a request: in `egress`, `BodySampler` accumulates one body's bytes and exposes `snapshot()`, `ClientWaitTimer` coordinates waits across tunnel events, and `Tunnel` owns one tunnel's sockets, parser, timer, site connection pool and outcome state.
- A class should clarify responsibilities through a small public interface and private methods. Keep fields initialized explicitly, and keep operation-specific variables local when other methods don't need them. Moving a function into `run()` and turning its locals into fields isn't enough to justify a class. A factory that configures and returns an existing object, such as `buildProxyServer`, can stay a function.
- Callers can construct a class and invoke its operation directly, as `serveConnect` does with `new Tunnel(...)` and `run()`. A function that only forwards to construction and a method call doesn't need to remain as a wrapper.
- Event handlers may be ordinary private methods called through short arrow callbacks, or arrow-function fields when passed directly as callbacks and needing to preserve `this`. Name methods that handle events after the event, such as `onRequest` and `onConnect`; a helper called by them can name the action, such as `destroy`.
- Helpers that use instance state are private methods. A pure helper used by one class or function can stay beside it as a local function. Keep domain-specific behavior near its caller: `BodySampler`'s `decodeUtf8` handles truncated samples and preserves a byte order mark, so it stays local. Extract a function to its own file when it needs independent testing or has stable consumers that share its behavior; move it to `util/` only when it serves a general purpose.
- No `static` members.
- Members are `private`, not `#`.
- An upstream's address and key are passed in as values, to the constructor or the function. Functions are imported rather than passed in, and a test that needs to replaces them with `mock.module`.
- A function with two or more parameters takes one object, destructured in its signature, so each call names its values, as `sendUpstreamRequest({ logger, reqId, clientLeftSignal, options })` does. A small helper can take its parameters in order, as `logRequestOutcome(logger, outcome)` and `sendProxyAnswer(res, status, message)` do. A function whose signature a library sets keeps it, as Hono's middleware `(c, next)` does. The logger is `logger`.
- A type in `types/` is data: an object isn't changed once it's made, though its fields needn't be marked `readonly`. State that changes over time stays in a function's local variables or a class's private fields, and a result is built in one go when it's complete.
- In `gateway`, logging goes through a `Logger`, the `StreamLogger` that `main.ts` builds once. `logRequests` sets it as `c.var.logger`, and each call passes the request's `c.var.reqId` in its fields. Unit tests pass `buildLoggerMock()`, from `src/log/Logger.mock.ts`, in its place.

## Tests and mocks

- A test sits beside the file it covers, as `<name>.test.ts`, and runs under `node --test` without opening a connection.
- A snapshot test's snapshots sit beside it as `<name>.test.ts.snapshot`. In `egress`, `pnpm test:update-snapshots` rewrites them after a deliberate change.
- A test replaces each module the file under test imports that would need a real connection with node:test's `mock.module`, then imports that file. Pure functions it calls stay real. The `test` script turns `mock.module` on with `--experimental-test-module-mocks`.
- A stand-in sits beside what it replaces, as `<name>.mock.ts`, and a type or helper only tests use ends in `.mock.ts` too. None of them goes into an image.
- A unit test never uses a real logger, only the logger's own tests do. It passes a stand-in whose level methods are mock functions, and checks the fields and message each one was called with. The stand-in sits in the package whose tests use it, as the gateway's `src/log/Logger.mock.ts` does, so unit tests run without `ltd-logger` built.

## Comments

- Comment only intent or constraints the code can't show, as briefly as you can, wrapped at the Prettier width of 100 columns.
- Don't describe where the code runs, such as the Mac or a container: the code doesn't depend on it.

## TypeScript

- Node runs the `.ts` files directly by stripping types, so only erasable syntax is allowed: no enums, namespaces or parameter properties. Relative imports name the `.ts` file.
- `tsconfig.json` extends `@tsconfig/strictest`. Override a setting only with a comment that says why.
- `pnpm build` compiles to `dist/`, beside `src/`, so paths from the code to the repo stay the same. It uses `tsconfig.build.json`, which leaves out the tests and mocks, since they run from source; `check` still type-checks them. Images run that output, and tests and mocks stay out of their build context too.
- TypeScript stays on 6.0 until typescript-eslint supports a newer version ([#50](https://github.com/dan-houle/llama-llama-thermal-drama/issues/50)).

## Checks

From the repo root, before committing:

```sh
pnpm check && pnpm lint && pnpm format:check && pnpm test && pnpm --filter ltd-egress test:integration
```

`pnpm test` runs only the unit tests. The last step runs egress's integration tests, `*.integration.ts`, which drive the proxy over loopback sockets with the real logger, so it builds the logger first.

`pnpm check-all` runs each package's own check set through `pnpm -r --workspace-concurrency=1 --if-present check-all`. Each package defines one, which runs `format:check`, `check`, `lint` and `test` in sequence, and in `egress` then `test:integration`, so it checks rather than fixes. The root `check`, `build` and `check-all` run one package at a time, since egress's and the gateway's build the logger first, and two builds writing `logger/dist/` at once could hand tsc a half-written file.

`pnpm format` fixes formatting. ESLint runs with its recommended rules, unchanged. Prettier runs with its default settings, except that the root `.prettierrc` sets 100 columns and single quotes for every package.
