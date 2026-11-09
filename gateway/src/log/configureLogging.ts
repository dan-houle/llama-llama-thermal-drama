// Sends the gateway's log through LogTape, at its level and above: each
// message to the console as a line, and with its properties to the log file
// as JSON lines, with credentials redacted. The file rotates at its size
// limit.
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { getRotatingFileSink } from "@logtape/file";
import {
  configure,
  getConsoleSink,
  getJsonLinesFormatter,
  getTextFormatter,
} from "@logtape/logtape";
import { redactByField } from "@logtape/redaction";
import type { LoggingOptions } from "./types/LoggingOptions.ts";

// Logged as <redacted> wherever a field has one of these names: in headers,
// and in a request body too.
const secretFields = [
  "authorization",
  "x-api-key",
  "proxy-authorization",
  "cookie",
];

export async function configureLogging(options: LoggingOptions): Promise<void> {
  await mkdir(dirname(options.file), { recursive: true });
  // Written in the background as soon as each entry is logged, so a large
  // record doesn't hold up the responses streaming through.
  const file = getRotatingFileSink(options.file, {
    maxSize: options.maxBytes,
    maxFiles: options.maxFiles,
    bufferSize: 0,
    nonBlocking: true,
    // A property goes beside LogTape's own fields, so one named @timestamp,
    // level, message or logger would replace that field.
    formatter: getJsonLinesFormatter({ properties: "flatten" }),
  });
  // Only the message, so bodies stay off the console. LogTape escapes control
  // characters in values, so a request can't send escape codes to it.
  const consoleSink = getConsoleSink({
    formatter: getTextFormatter({
      timestamp: isoTime,
      category: ".",
      value: "bare",
    }),
  });
  await configure({
    reset: true,
    sinks: {
      console: consoleSink,
      file: redactByField(file, {
        fieldPatterns: secretFields,
        action: redacted,
        // Far above any request, so the log never drops a message or level.
        // The defaults cut arrays at 1,000 entries and nesting at 20.
        maxDepth: 1000,
        maxProperties: Number.MAX_SAFE_INTEGER,
      }),
    },
    loggers: [
      {
        category: ["gateway"],
        sinks: ["console", "file"],
        lowestLevel: options.level,
      },
      // LogTape's own diagnostics, such as a sink that failed.
      {
        category: ["logtape", "meta"],
        sinks: ["console"],
        lowestLevel: "warning",
      },
    ],
  });
}

// The time of day in UTC, as ISO 8601.
function isoTime(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(11);
}

function redacted(): string {
  return "<redacted>";
}
