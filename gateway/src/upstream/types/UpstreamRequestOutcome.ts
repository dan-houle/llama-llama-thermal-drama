export type UpstreamRequestOutcome = {
  result: 'completed' | 'aborted' | 'failed';
  upstreamStatus: number | undefined;
  upstreamFirstByteTime: number | undefined;
  upstreamResponseTime: number;
};
