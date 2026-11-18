# TypeScript packages

How the TypeScript packages here are written. Each is a pnpm workspace package that Node runs directly, and whose image runs the compiled JavaScript.

## Layout

- Code and tests live in `src/`, in a folder per feature or component, such as `src/guards/` or `src/log/`.
- The entry point is `src/main.ts`. It reads the configuration, builds the objects and starts them. Nothing else reads `process.env`.
- Configuration lives in `src/config/`: the defaults in `defaults.ts`, and a pure function that reads environment variables over them and checks them. In `gateway`, `resolveConfig(env)` checks them against `ConfigSchema.ts` and throws on the first invalid variable, naming it but not its value. A value someone might tune belongs there. A fixed rule, such as which paths access control allows, stays with the code it defines.
- Each file holds one class, or one exported function plus any helpers only it uses.
- Class files are named after the class, in PascalCase, and function files after the function (`rejectUnknownHosts.ts`).
- Types and interfaces live in a `types/` folder beside the code that owns them, one per file, named after the type.
- In `gateway`, a TypeBox schema and the type derived from it share a file, in a `schemas/` folder beside the routes that use it. The smaller schemas it's built from may share the file too.

## Classes and functions

- A small stateless decision or transformation is a pure function: plain values in, plain values out, so a test needs no network or file system.
- Other stateless steps, such as sending an error response or reading a file, are functions too, side effects and all.
- One request in progress is an async function that reads top to bottom, in the order things happen. A short callback, such as an event listener, may use the function's local variables. A step worth testing on its own goes in its own file.
- Something that outlives one request and keeps state across events, such as a server or a log file, may be a class. Its event handlers are arrow-function fields, so they can be passed as listeners as they are.
- A helper only one class uses is a private method of that class, whether or not it uses the instance. If its logic is worth testing on its own, it's a function in its own file instead.
- No `static` members.
- Members are `private`, not `#`.
- An upstream's address and key are passed in as values, to the constructor or the function. Functions are imported rather than passed in, and a test that needs to replaces them with `mock.module`.
- A type in `types/` is data: an object isn't changed once it's made, though its fields needn't be marked `readonly`. State that changes over time stays in a function's local variables or a class's private fields, and a result is built in one go when it's complete.
- In `gateway`, logging goes through Fastify's pino logger: code logs with `request.log` or `reply.log`, so each line carries its request's ID, and `main.ts` builds the logger's options once. A test that checks what was logged gives the logger a stream that collects the lines.

## Tests and mocks

- A test sits beside the file it covers, as `<name>.test.ts`, and runs under `node --test` without opening a connection.
- A test replaces each module the file under test imports that would need a real connection with node:test's `mock.module`, then imports that file. Pure functions it calls stay real. The `test` script turns `mock.module` on with `--experimental-test-module-mocks`.
- A stand-in sits beside what it replaces, as `<name>.mock.ts`, and a type or helper only tests use ends in `.mock.ts` too. None of them goes into an image.

## Comments

- Comment only intent or constraints the code can't show, as briefly as you can, wrapped at the Prettier width of 100 columns.
- Don't describe where the code runs, such as the Mac or a container: the code doesn't depend on it.

## TypeScript

- Node runs the `.ts` files directly by stripping types, so only erasable syntax is allowed: no enums, namespaces or parameter properties. Imports name the `.ts` file.
- `tsconfig.json` extends `@tsconfig/strictest`. Override a setting only with a comment that says why.
- `pnpm build` compiles to `dist/`, beside `src/`, so paths from the code to the repo stay the same. Images run that output, and tests and mocks stay out of their build context.
- TypeScript stays on 6.0 until typescript-eslint supports a newer version ([#50](https://github.com/dan-houle/llama-llama-thermal-drama/issues/50)).

## Checks

From the repo root, before committing:

```sh
pnpm check && pnpm lint && pnpm format:check && pnpm test && pnpm --filter ltd-egress test:integration
```

`pnpm test` runs only the unit tests. The last step runs egress's integration tests, `*.integration.ts`, which drive the proxy over loopback sockets.

`pnpm check-all` runs each package's own check set through `pnpm -r --if-present check-all`. Both packages define one, which runs `format:check`, `check`, `lint` and `test` in sequence, and in `egress` then `test:integration`, so it checks rather than fixes.

`pnpm format` fixes formatting. ESLint runs with its recommended rules, unchanged. Prettier runs with its default settings, except that the root `.prettierrc` sets 100 columns and single quotes for both packages.
