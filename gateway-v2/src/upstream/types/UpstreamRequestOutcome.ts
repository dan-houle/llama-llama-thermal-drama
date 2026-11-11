export type UpstreamRequestOutcome = {
  result: 'completed' | 'aborted' | 'errored';
  upstreamStatus: number | undefined;
  upstreamFirstByteTime: number | undefined;
  upstreamResponseTime: number;
};
