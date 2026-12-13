
const readline = require("node:readline/promises");

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  const apiKey = await rl.question("Enter Twelve Data API key: ");
  rl.close();

  if (!apiKey.trim()) {
    console.error("API key is required.");
    process.exitCode = 1;
    return;
  }

  const url =
    `wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(apiKey.trim())}`;

  const ws = new WebSocket(url);

  let eventCount = 0;
  let finished = false;
  let timeout;
  let heartbeat;

  function finish() {
    if (finished) return;

    finished = true;

    clearTimeout(timeout);
    clearInterval(heartbeat);

    console.log("\nTest window finished.");
    console.log(`Price events received: ${eventCount}`);

    if (
      ws.readyState === WebSocket.OPEN ||
      ws.readyState === WebSocket.CONNECTING
    ) {
      ws.close();
    }
  }

  ws.addEventListener("open", () => {
    console.log("WebSocket connected.");

    ws.send(JSON.stringify({
      action: "subscribe",
      params: {
        symbols: "BTC/USD"
      }
    }));

    console.log("Subscription request sent for BTC/USD.");

    // Send heartbeat every 10 seconds.
    heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          action: "heartbeat"
        }));

        console.log("Heartbeat sent.");
      }
    }, 10000);

    // Stop the test after 30 seconds.
    timeout = setTimeout(finish, 30000);
  });

  ws.addEventListener("message", (event) => {
    let data;

    try {
      data = JSON.parse(event.data);
    } catch {
      console.log("Non-JSON message received.");
      return;
    }

    if (data.event === "price") {
      eventCount++;
      console.log("PRICE EVENT:", JSON.stringify(data));
    } else {
      console.log("SERVER MESSAGE:", JSON.stringify(data));
    }
  });

  ws.addEventListener("error", () => {
    console.log("WebSocket error occurred.");
  });

  ws.addEventListener("close", (event) => {
    console.log(`WebSocket closed. Code: ${event.code}`);

    if (!finished) {
      finish();
    }
  });
}

main().catch((error) => {
  console.error("Test failed:", error.message);
  process.exitCode = 1;
});
