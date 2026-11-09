import { buildApp } from "./buildApp.ts";

const app = buildApp({ logger: true });
try {
  await app.listen({ port: 4242 });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
