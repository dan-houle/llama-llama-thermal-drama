# Egress: logging without pino

A proposal, drafted 2026-11-18 and not yet agreed. Nothing here is built. The aim is that each of egress's runtime dependencies has no dependencies of its own. `typebox` and `yaml` already qualify; `pino` brings 12 packages. A logger of about 100 lines in `src/log/` can write the same lines, and the egress image would go from 15 packages to 2. LogTape, a logging library with no dependencies, is compared near the end, before the open questions.

## Where things stand

`pino` ~10.4.0 depends on `@pinojs/redact`, `atomic-sleep`, `on-exit-leak-free`, `pino-abstract-transport` (which adds `split2`), `pino-std-serializers`, `process-warning`, `quick-format-unescaped`, `real-require`, `safe-stable-stringify`, `sonic-boom` and `thread-stream`. That's 13 packages and about 2.4 MB, from the repos of six authors, most of them pino's maintainers.

What egress uses:

- One logger, built in `src/main.ts` from `buildLoggerOptions`: the level, an ISO `time`, no `pid` or `hostname`, redaction of the four credential headers under `headers`, and a transport with two `pino/file` targets, stdout and `EGRESS_LOG_FILE`.
- `trace`, `info`, `warn`, `error` and `fatal`, always called as `(fields, message)`. No child loggers, and nothing calls `debug`, though `EGRESS_LOG_LEVEL` accepts it.
- The `Logger` type, imported in 11 files that pass the logger along.
- The default `err` serializer, at 7 call sites. It writes `type`, `message`, `stack` and the error's own properties. The `error` field in request and tunnel lines is a plain string already.
- In tests: `buildLoggerOptions.test.ts` checks redaction, and the integration tests' `startProxy` builds a pino logger whose stream collects the lines. They check `level` as a number (`30`, `40`), `msg`, and `err.message`.

What pino does behind that:

- The transport runs both targets in a worker thread, loading `pino/file` by name when the proxy starts. Writes leave the main thread.
- On exit it flushes the worker synchronously, sleeping up to 100 ms, so the `fatal` line before each `process.exit(1)` and the `stopping` line reach the file.
- A failed write ends the worker, and the error comes back to the main thread as an unhandled `error` event. As far as the code reads, that's what keeps the README's promise that "a line that can't be written later ... crashes the proxy". This wasn't tested here.
- Its JSON is safe for cycles. That matters: a TLS name-mismatch error from a site carries the site's certificate, and a self-signed root is its own `issuerCertificate`. At `trace`, `sendToSite` logs such an error as `err`. pino writes `"[Circular]"` there, while `JSON.stringify` throws.

## What a replacement must keep

1. The line layout in `egress/README.md` ("Logs"): `level` as pino's number, `time` in ISO, the fields in the order given with `undefined` ones left out, then `msg`.
2. pino's six level names and numbers, and filtering below `EGRESS_LOG_LEVEL`.
3. `[Redacted]` for the four credential headers under `headers`. `credentialHeaders.ts` relies on it: "a header a line shows redacted never went out".
4. `err` as `type`, `message`, `stack` and own properties, without throwing on a cycle. The README documents the allowlist's `err`.
5. The same lines to stdout and to the file.
6. A failed write crashes the proxy.
7. A line logged just before `process.exit` gets written.

## What was checked

Checked 2026-11-18 on the Mac, with Node 24.22.3.

- **pino's output.** A probe with egress's options gave the layout above. A field named `msg` comes out twice, but egress logs none. An `Error` under any key other than `err` comes out as `{}`, and egress puts errors only under `err`.
- **A prototype.** A logger class of 105 lines, kept out of the repo, logged the same five calls as pino: startup, a refusal with credential headers and a body, a `fatal` with a file error, an `error` with the TLS error above, and one object referenced twice. Four lines were identical apart from `time`. The TLS error's line had the same fields in another key order, since pino sorts keys once it finds a cycle. A `trace` call below the level was dropped by both.
- **Node.** Node 24 has no built-in logger (`node:logger` doesn't exist).

## Proposed approach

- `src/log/Logger.ts`: a class with `trace`, `debug`, `info`, `warn`, `error` and `fatal(fields, message)`. Its constructor takes `{ level, destinations }`. It filters by level, builds the line in one go and writes it to each destination. Local helpers redact the credential headers, serialize `err`, and mark cycles with `[Circular]` in a `JSON.stringify` replacer.
- `src/log/types/LogLevel.ts` for the six names, and `src/log/types/LogDestination.ts`, `{ write(line: string): void }`.
- Writes are synchronous: `src/log/writeLineSync.ts` calls `fs.writeSync` until the whole line is written. It writes a `Buffer` from an offset, since for a string `writeSync`'s third argument is a file position, which fails on a pipe with `ESPIPE`. A line is written before the call returns, so the exit paths need nothing more, and a failed write throws at the call. Reading the call paths, that throw crashes the proxy on each of them: a listener's throw is an uncaught exception, and in `serveConnect` or `serveRequest` it reaches the handler's `.catch`, whose own `logger.error` throws again, as an unhandled rejection.
- `src/main.ts` keeps the file descriptor it opens at start to check the file, in place of closing it, and gives the logger two destinations: one for stdout (descriptor 1) and one for the file. The comment about pino writing its log on exit goes.
- Tests: `Logger.test.ts` replaces `buildLoggerOptions.test.ts`, covering the layout, levels, redaction, `err`, and cycles. `startProxy` builds a `Logger` with a destination that collects lines, and the integration assertions stay as they are. The destinations list has two real users in `main.ts`, so tests aren't its only reason.
- The other files change their `Logger` import from `pino` to `../log/Logger.ts`. `ConfigSchema.ts` keeps its level list, with its comment pointing at `Logger`. `package.json` and the lockfile lose `pino` for egress. The README's `src/log/` row says "The logger" in place of "The logger's options".

In all: 5 new files, 2 deleted, and 17 edited, 11 of them only for the import.

## Tradeoffs and risks

- **Synchronous writes on the main thread.** Each line holds up the proxy until it's written, to the logs mount and to Docker's stdout. Measured 2026-11-19 in the `ltd-egress` image, with nothing else running: a 2 KB line took a median 16 µs to the logs mount and 1 µs to stdout. A 90 KB line, the most a 64 KiB body sample as base64 makes, took about 50 µs and 150 µs, and never over 0.5 ms. That's small next to a request's time on the network. The exposure is on Docker's side: if its log reader stops draining stdout, the pipe fills and the proxy waits for it, where pino would go on queueing in memory. Asynchronous streams would avoid the wait, but the exit paths would then have to wait for them to drain, and a failed write would arrive later as an `error` event.
- **stdout can refuse a write.** If descriptor 1 is non-blocking, `writeSync` can throw `EAGAIN` or write part of a line. `sonic-boom` retries both. Whether Docker's stdout ever does this is unchecked. Retrying `EAGAIN` with a short `Atomics.wait` sleep, as `atomic-sleep` does, is about 10 lines. Otherwise, the stdout copy could go.
- **Our own code, in place of a widely used library.** About 100 lines and their tests to keep correct. The `err` output differs where pino does more: it appends a `cause` chain to `message` and `stack`, and writes out an `AggregateError`'s `errors`. The proxy's errors seldom carry either.
- **The repo keeps pino.** The gateway depends on it directly and through Fastify, 50 runtime packages in all, so pino stays in the lockfile and the pnpm store. The gain is the egress image and process.

## On the rule itself

A count of dependencies stands in for two things: how many publishers can put code into the image with a release, and how much machinery runs. It isn't a measure of size. `typebox` has no dependencies, but it's 1,419 files and 6.1 MB, more than twice pino's whole tree. The `minimumReleaseAge` of 3 days in `pnpm-workspace.yaml` already slows a bad release from any of them.

For egress the rule still looks right. It's the one process with a route to the web, so its dependencies are the ones worth narrowing most. The replacement is small, and dropping pino also drops a worker thread, a module loaded by name at run time, and exit hooks.

## LogTape

Checked 2026-11-18 by reading the published code of `@logtape/logtape`, `@logtape/file` and `@logtape/redaction` 2.4.2, released 2026-10-18. None of it was run.

- **The rule.** It qualifies. The core has no dependencies, and the file and redaction packages declare only the core, as a peer dependency. All three have one maintainer, Hong Minhee, where pino's tree has six authors.
- **Size.** The core is 188 KB of JavaScript, the file package 52 KB and the redaction package 36 KB. Much of it is for things egress wouldn't use, such as contexts, scoped configuration, ANSI and logfmt formatters, and buffering sinks.
- **Machinery.** No worker threads and nothing loaded by name. It adds one `process.on('exit')` hook, to flush and close its sinks.

Against the requirements above:

1. **Layout.** Its JSON Lines formatter, with `properties: 'flatten'`, writes `{"@timestamp":…,"level":"WARN","message":…,"logger":"egress",…}`. The keys differ, the level is a string, the message comes before the fields, and there's a `logger` field. Keeping today's layout takes a formatter of our own, and LogTape doesn't export the cycle-safe JSON it uses, so that part would be ours again.
2. **Levels.** `warning` in place of `warn`, though `logger.warn()` works as an alias. `EGRESS_LOG_LEVEL=warn` would need mapping, or the setting would change.
3. **Redaction.** `redactByField` matches field names at any depth and deletes them, unless given an `action` such as `() => '[Redacted]'`. Doing it in our own code is about 5 lines, without the package.
4. **`err`.** Its formatter writes any `Error`, under any key, as `name`, `message`, `stack`, `cause`, `errors` and own properties, safe for cycles. That's more than the prototype does, but `type` becomes `name`.
5. **Destinations.** The console sink sends `warning` and above to `console.warn` and `console.error`, so to stderr, unless its `levelMap` sends them to `console.log`.
6. **A failed write.** It doesn't crash. LogTape catches an error thrown by a sink, reports it to its meta logger, and carries on. A sink of our own could rethrow it on `process.nextTick`.
7. **Lines before exit.** The file sink flushes on `exit`. But by default a line of 200 bytes or more, which is nearly every request line, waits in memory until later lines take the buffer past 4 to 16 KiB, or one arrives 5 s later. An idle proxy can hold its last lines until it exits, and a kill, such as at the 1 GB memory limit, loses them. With `bufferSize: 0` each line is written at once, then `fsync`ed: a median 46 µs for a 2 KB line on the logs mount, against 16 µs without.

Also:

- Configuration is global: `configureSync()` once in `main.ts`, which throws if called again without `reset: true`. The integration tests' logger for each proxy becomes a reset in `startProxy`, which works only while a file's tests run one at a time.
- Unless the meta logger is configured, LogTape gives it a console sink and logs a line about itself at start, in text, to stdout.
- Calls take the message first, as in `logger.warn('request refused', fields)`, so 15 calls change. Braces in a message are placeholders.

A LogTape version that keeps egress's promises would use only the core: its JSON Lines formatter, a sink of our own that writes each line synchronously and crashes on a failed write, and redaction in our code. That's about 40 lines of ours in place of 100, a new log layout, and global configuration in place of a logger passed by value.

The own logger still looks better. LogTape meets the rule and fits better than pino, but the parts that matter most for an audit log, when a line is written and what happens when it can't be, are parts egress would write itself either way, since LogTape's defaults do the opposite. What it would add is its formatter, and keeping today's layout means writing that too.

## Open questions

1. Keep the stdout copy, with an `EAGAIN` retry, or write only the file? Keeping it is the smaller change, and `docker compose logs egress` keeps working.
2. Synchronous writes, as proposed, or asynchronous streams with a drain before each exit?
3. Redact in the logger, as pino does now, or where `headers` are logged? The logger keeps the guarantee for any field named `headers` added later.
4. Match pino's `cause` chains and `AggregateError` output, or keep `err` to `type`, `message`, `stack` and own properties?
5. Does the rule cover only egress, or the gateway too, which would mean leaving Fastify?
6. Should a check enforce the rule, such as one that fails when an egress dependency declares dependencies of its own, or is review enough?
7. The own logger, or LogTape's core with its layout and a sink of our own?

## Verification

When it's built:

- The repo's checks, from `docs/typescript.md`.
- The Verify steps in `egress/README.md`, in a real session, then `docker compose logs egress` to see the lines on stdout.
- A failed write: start the container with `EGRESS_LOG_FILE=/dev/full`, which opens but refuses every write, and expect a crash at the `listening` line. Try it before the change too, to confirm what pino does today.
- The cost of synchronous writes: time an `npm install` of a sizable project through the proxy before and after.
