// How a request in a tunnel ended.
export type RequestEnding = {
  result: 'completed' | 'refused' | 'failed';
  status: number | undefined; // the client's answer, if it got one
  reason: string | undefined; // why the policy refused it
  error: string | undefined;
  responseBytes: number; // the response body, as the site sent it
};
