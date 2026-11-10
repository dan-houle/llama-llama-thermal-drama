# TypeScript packages

How the TypeScript packages here are written. Each is a pnpm workspace package that Node runs directly, and whose image runs the compiled JavaScript.

## Layout

- Code and tests live in `src/`, in a folder per feature or component, such as `src/access/` or `src/log/`.
- The entry point is `src/main.ts`. It reads the configuration, builds the objects and starts them. Nothing else reads `process.env`.
- Configuration lives in `src/config/`: the defaults in `defaults.ts`, and `readConfig(env)`, a pure function that reads environment variables over them, checks them, and throws one error listing every problem. A value someone might tune belongs there. A fixed rule, such as which paths access control allows, stays with the code it defines.
- Each file holds one class, or one exported function plus any helpers only it uses.
- Class files are named after the class, in PascalCase (`GatewayServer.ts`), and function files after the function (`accessRefusalFor.ts`).
- Types and interfaces live in a `types/` folder beside the code that owns them, one per file, named after the type.

## Classes and functions

- A small stateless decision or transformation is a pure function: plain values in, plain values out, so a test needs no network or file system.
- Other stateless steps, such as sending an error response or reading a file, are functions too, side effects and all.
- Anything that keeps state across events or callbacks, such as a server, one request in progress or a log file, is a class. Its event handlers are arrow-function fields, so they can be passed as listeners as they are.
- In production code, no function declares another function inside it. State that callbacks share belongs in a class.
- A helper only one class uses is a private method of that class, whether or not it uses the instance. If its logic is worth testing on its own, it's a function in its own file instead.
- No `static` members.
- Members are `private`, not `#`.
- Dependencies such as an upstream are passed in, to the constructor or the function, so a test can pass a stand-in.
- A type in `types/` is data: an object isn't changed once it's made, though its fields needn't be marked `readonly`. State that changes over time is a class's private fields, and a result is built in one go when it's complete.
- Logging goes through LogTape: code gets a logger with `getLogger` and a category rather than having one passed in, and `main.ts` configures the sinks once. A test that checks what was logged configures its own sink and calls `reset()` afterwards.

## Tests and mocks

- A test sits beside the file it covers, as `<name>.test.ts`, and runs under `node --test` with no network.
- A stand-in sits beside what it replaces, as `<name>.mock.ts`, and a type only tests use ends in `.mock.ts` too. Neither goes into an image.

## Comments

- Comment only intent or constraints the code can't show, as briefly as you can, wrapped at 80 columns.
- Don't describe where the code runs, such as the Mac or a container: the code doesn't depend on it.

## TypeScript

- Node runs the `.ts` files directly by stripping types, so only erasable syntax is allowed: no enums, namespaces or parameter properties. Imports name the `.ts` file.
- `tsconfig.json` extends `@tsconfig/strictest`. Override a setting only with a comment that says why.
- `pnpm build` compiles to `dist/`, beside `src/`, so paths from the code to the repo stay the same. Images run that output, and tests and mocks stay out of their build context.
- TypeScript stays on 6.x until typescript-eslint supports 7 (`docs/backlog.md`).

## Checks

From the repo root, before committing:

```sh
pnpm check && pnpm lint && pnpm format:check && pnpm test
```

`pnpm format` fixes formatting. ESLint and Prettier run with their default settings.
