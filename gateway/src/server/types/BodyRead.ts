export type BodyRead = {
  readonly body: Buffer | null; // null when over the limit
  readonly received: number;
};
