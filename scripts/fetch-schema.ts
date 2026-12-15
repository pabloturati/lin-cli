// Downloads Linear's GraphQL schema by introspection and saves it as SDL.
// Usage: npm run schema   (LINEAR_API_KEY from .env or the environment)
import { buildClientSchema, getIntrospectionQuery, printSchema } from "graphql";

const key = process.env.LINEAR_API_KEY;
if (!key) {
  console.error("LINEAR_API_KEY is not set");
  process.exit(4);
}
const res = await fetch("https://api.linear.app/graphql", {
  method: "POST",
  headers: { "content-type": "application/json", authorization: key },
  body: JSON.stringify({ query: getIntrospectionQuery() }),
});
if (!res.ok) {
  console.error(`introspection failed: HTTP ${res.status}`);
  process.exit(1);
}
const body = (await res.json()) as { data?: any; errors?: unknown };
if (!body.data) {
  console.error("introspection returned no data");
  process.exit(1);
}
const sdl = printSchema(buildClientSchema(body.data));
await Bun.write(new URL("../schema/linear.graphql", import.meta.url), sdl + "\n");
console.log(`schema/linear.graphql written (${sdl.length} bytes, complexity ${res.headers.get("x-complexity")})`);
