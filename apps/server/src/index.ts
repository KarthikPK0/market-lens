import { createMarketLensServer, SERVICE_NAME } from "./app.ts";
import { LiveMarketPipeline } from "./live-pipeline.ts";

const rawPort = process.env["PORT"] ?? "8787";
const port = Number.parseInt(rawPort, 10);
const host = process.env["HOST"] ?? "127.0.0.1";

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  console.error("PORT must be an integer between 1 and 65535.");
  process.exitCode = 1;
} else {
  const apiKey = process.env["TWELVE_DATA_API_KEY"];
  const livePipeline = apiKey?.trim() ? new LiveMarketPipeline({ apiKey }) : undefined;
  livePipeline?.start();
  const server = createMarketLensServer(livePipeline);

  server.listen(port, host, () => {
    console.log(`${SERVICE_NAME} listening on http://${host}:${port}`);
    console.log("BTC/USD history and live stream are enabled when TWELVE_DATA_API_KEY is configured.");
  });

  const shutdown = (signal: string): void => {
    console.log(`Received ${signal}; closing HTTP server.`);
    livePipeline?.stop();
    server.close(() => {
      process.exit(0);
    });
  };

  process.on("SIGINT", () => {
    shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    shutdown("SIGTERM");
  });
}
