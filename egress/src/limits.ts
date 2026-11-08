// A larger request body is refused, or cut off if its size wasn't declared.
export const MAX_REQUEST_BODY = 16 * 1024 * 1024;

// A tunnel or outbound connection idle this long is closed.
export const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
