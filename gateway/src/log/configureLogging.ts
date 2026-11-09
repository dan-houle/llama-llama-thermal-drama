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

// Exact, case-sensitive names, at any depth. Node lowercases header names.
const redactedFieldNames = [
  "authorization",
  "x-api-key",
  "proxy-authorization",
  "cookie",
];

export async function configureLogging(options: LoggingOptions): Promise<void> {
  await mkdir(dirname(options.file), { recursive: true });
  const file = getRotatingFileSink(options.file, {
    maxSize: options.maxBytes,
    maxFiles: options.rotatedFilesKept,
    // Unbuffered. Only fsync runs off the event loop.
    bufferSize: 0,
    nonBlocking: true,
    // Properties sit beside LogTape's fields, so none may be named level,
    // message, logger or @timestamp.
    formatter: getJsonLinesFormatter({ properties: "flatten" }),
  });
  // Message only, so bodies stay off the console. LogTape escapes values.
  const consoleSink = getConsoleSink({
    formatter: getTextFormatter({
      timestamp: utcTimeOfDay,
      category: ".",
      value: "bare",
    }),
  });
  await configure({
    reset: true,
    sinks: {
      console: consoleSink,
      file: redactByField(file, {
        fieldPatterns: redactedFieldNames,
        action: redacted,
        // LogTape's defaults (20 deep, 1,000 entries) would truncate requests.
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
      // LogTape's own diagnostics.
      {
        category: ["logtape", "meta"],
        sinks: ["console"],
        lowestLevel: "warning",
      },
    ],
  });
}

function utcTimeOfDay(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(11);
}

function redacted(): string {
  return "<redacted>";
}
