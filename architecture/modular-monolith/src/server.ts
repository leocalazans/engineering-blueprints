/** Servidor do exemplo: `npm start` (PORT, default 8090). */
import { createServer } from "node:http";
import { createApp } from "./app.ts";

const port = Number(process.env["PORT"] ?? 8090);
const app = createApp();
createServer((request, response) => {
  void app.handler(request, response);
}).listen(port, "127.0.0.1", () => {
  console.log(
    `example-modular-monolith em http://127.0.0.1:${port} (health: /healthz)`,
  );
});
