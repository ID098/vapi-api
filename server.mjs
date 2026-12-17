// vapi-api: paid x402 API (price data, AI text, AI image) for vAPI Call listing.
// Express is the production path. Configuration is environment-only:
//
//   PAY_TO            payout wallet (default: owner's wallet below)
//   NETWORK           CAIP-2 network. Default eip155:84532 (Base Sepolia, safe).
//                     Mainnet listing needs eip155:8453 (Base).
//   FACILITATOR       x402 | payai | cdp   (default: x402, testnet only)
//                       payai -> https://facilitator.payai.network (mainnet, no key,
//                                free credits; verified /supported 2026-12-14)
//                       cdp   -> https://api.cdp.coinbase.com/platform/v2/x402
//                                (mainnet; needs CDP_API_KEY_ID + CDP_API_KEY_SECRET
//                                 and the @coinbase/cdp-sdk package for JWT auth)
//   FACILITATOR_URL   explicit facilitator URL override (wins over FACILITATOR)
//   ROUTER_API_KEY    vAPI Router key for /ai/* in production hosting.
//                     Without it, falls back to the local Muse connector helper
//                     (only works on the owner's Muse machine).
//   TEXT_MODEL        default venice/claude-haiku-5-5 (tested 2026-12-13:
//                     ~$0.000037/answer, ~1.3s; ~4x cheaper than 0g/0gm-1.0)
//   IMAGE_MODEL       default venice/z-image-turbo ($0.01/image upstream)
//   PORT              default 4021
import express from "express";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";

const execFileAsync = promisify(execFile);

const PAY_TO = process.env.PAY_TO || "0xb17a3CF0db9818e4E6C67da95afcc643B5BC2352";
const NETWORK = process.env.NETWORK || "eip155:84532";
const TEXT_MODEL = process.env.TEXT_MODEL || "venice/claude-haiku-5-5";
const IMAGE_MODEL = process.env.IMAGE_MODEL || "venice/z-image-turbo";
const ROUTER_HELPER =
  process.env.ROUTER_HELPER ||
  "/home/hatch/workspace/custom-connectors/custom.vapi-router/bin/client.py";

const FACILITATORS = {
  x402: "https://x402.org/facilitator", // testnets only; rejects Base mainnet
  payai: "https://facilitator.payai.network", // mainnet, no API key to start
  cdp: "https://api.cdp.coinbase.com/platform/v2/x402", // mainnet, CDP keys
};
const facilitatorName = (process.env.FACILITATOR || "x402").toLowerCase();
const facilitatorUrl =
  process.env.FACILITATOR_URL || FACILITATORS[facilitatorName];
if (!facilitatorUrl) {
  throw new Error(
    `unknown FACILITATOR=${facilitatorName}; use x402, payai, cdp, or set FACILITATOR_URL`,
  );
}
if (NETWORK === "eip155:8453" && facilitatorName === "x402" && !process.env.FACILITATOR_URL) {
  throw new Error(
    "Base mainnet (eip155:8453) is rejected by the x402.org facilitator; " +
      "set FACILITATOR=payai or FACILITATOR=cdp",
  );
}

async function cdpAuthHeaders() {
  const apiKeyId = process.env.CDP_API_KEY_ID;
  const apiKeySecret = process.env.CDP_API_KEY_SECRET;
  if (!apiKeyId || !apiKeySecret) {
    throw new Error("FACILITATOR=cdp needs CDP_API_KEY_ID and CDP_API_KEY_SECRET");
  }
  let generateJwt;
  try {
    ({ generateJwt } = await import("@coinbase/cdp-sdk/auth"));
  } catch {
    throw new Error(
      "FACILITATOR=cdp needs the @coinbase/cdp-sdk package: pnpm add @coinbase/cdp-sdk",
    );
  }
  const make = async (method, path) => ({
    Authorization: `Bearer ${await generateJwt({
      apiKeyId,
      apiKeySecret,
      requestMethod: method,
      requestHost: "api.cdp.coinbase.com",
      requestPath: path,
    })}`,
  });
  return {
    verify: await make("POST", "/platform/v2/x402/verify"),
    settle: await make("POST", "/platform/v2/x402/settle"),
    supported: await make("GET", "/platform/v2/x402/supported"),
  };
}

const facilitatorClient = new HTTPFacilitatorClient({
  url: facilitatorUrl,
  ...(facilitatorName === "cdp" && !process.env.FACILITATOR_URL
    ? { createAuthHeaders: cdpAuthHeaders }
    : {}),
});
const resourceServer = new x402ResourceServer(facilitatorClient).register(
  NETWORK,
  new ExactEvmScheme(),
);

const ROUTES = {
  "GET /price/:symbol": {
    accepts: [{ scheme: "exact", price: "$0.005", network: NETWORK, payTo: PAY_TO }],
    description: "Crypto spot price in USD (CoinGecko id, e.g. /price/bitcoin)",
  },
  "POST /ai/text": {
    accepts: [{ scheme: "exact", price: "$0.01", network: NETWORK, payTo: PAY_TO }],
    description: "AI text completion. JSON body: {prompt}",
  },
  "POST /ai/image": {
    accepts: [{ scheme: "exact", price: "$0.05", network: NETWORK, payTo: PAY_TO }],
    description: "AI image generation. JSON body: {prompt}",
  },
};

const app = express();
app.use(express.json());
app.use(paymentMiddleware(ROUTES, resourceServer));

// --- free discovery / health (helps vapi check + listing probe) ---
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "vapi-api", network: NETWORK });
});

app.get("/", (_req, res) => {
  res.json({
    service: "vapi-api",
    description: "Paid x402 API: crypto prices, AI text, AI image. USDC per call.",
    payment: { protocol: "x402", scheme: "exact", network: NETWORK, payTo: PAY_TO },
    endpoints: Object.entries(ROUTES).map(([route, cfg]) => ({
      route,
      price: cfg.accepts[0].price,
      description: cfg.description,
    })),
    openapi: "/openapi.json",
    health: "/health",
  });
});

app.get("/openapi.json", (_req, res) => {
  const paid = (price, description, extra = {}) => ({
    summary: description,
    description: `Paid endpoint: x402 exact, ${price} USDC on ${NETWORK}, payTo ${PAY_TO}.`,
    responses: {
      200: { description: "OK (after payment)" },
      402: { description: "Payment Required (x402 challenge)" },
    },
    ...extra,
  });
  const promptBody = {
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            properties: { prompt: { type: "string" } },
            required: ["prompt"],
          },
        },
      },
    },
  };
  res.json({
    openapi: "3.1.0",
    info: {
      title: "vapi-api",
      version: "1.0.0",
      description: "Crypto spot prices, AI text and AI image, paid per call in USDC via x402.",
    },
    paths: {
      "/health": { get: { summary: "Health check (free)", responses: { 200: { description: "OK" } } } },
      "/price/{symbol}": {
        get: paid("$0.005", "Crypto spot price in USD (CoinGecko id)", {
          parameters: [
            { name: "symbol", in: "path", required: true, schema: { type: "string" }, example: "bitcoin" },
          ],
        }),
      },
      "/ai/text": { post: paid("$0.01", "AI text completion", promptBody) },
      "/ai/image": { post: paid("$0.05", "AI image generation", promptBody) },
    },
  });
});

// --- paid handlers ---
app.get("/price/:symbol", async (req, res) => {
  const id = req.params.symbol.toLowerCase();
  try {
    const r = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=usd`,
    );
    const data = await r.json();
    if (!data[id]) return res.status(404).json({ error: `unknown symbol: ${id}` });
    res.json({ symbol: id, usd: data[id].usd, source: "coingecko" });
  } catch (err) {
    res.status(502).json({ error: `price upstream failed: ${err.message}` });
  }
});

async function routerCall(kind, payload) {
  // Production: direct Router API with the owner's key from env.
  if (process.env.ROUTER_API_KEY) {
    const path = kind === "chat" ? "/chat/completions" : "/images/generations";
    const r = await fetch(`https://router.vapinetwork.ai/v1${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.ROUTER_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(180000),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(`router HTTP ${r.status}: ${JSON.stringify(data).slice(0, 300)}`);
    return data;
  }
  // Local fallback: Muse connector helper (owner's machine only).
  const args =
    kind === "chat"
      ? ["chat", "--model", payload.model, "--prompt", payload.messages[0].content,
         "--max-tokens", String(payload.max_tokens)]
      : ["image", "--model", payload.model, "--prompt", payload.prompt];
  const { stdout } = await execFileAsync("python3", [ROUTER_HELPER, ...args], {
    timeout: 240000,
  });
  return JSON.parse(stdout);
}

app.post("/ai/text", async (req, res) => {
  const prompt = req.body?.prompt;
  if (!prompt) return res.status(400).json({ error: "body {prompt} required" });
  try {
    const out = await routerCall("chat", {
      model: TEXT_MODEL,
      messages: [{ role: "user", content: String(prompt) }],
      max_tokens: 1000,
    });
    res.json(out);
  } catch (err) {
    res.status(502).json({ error: `ai/text failed: ${err.message}` });
  }
});

app.post("/ai/image", async (req, res) => {
  const prompt = req.body?.prompt;
  if (!prompt) return res.status(400).json({ error: "body {prompt} required" });
  try {
    const out = await routerCall("image", {
      model: IMAGE_MODEL,
      prompt: String(prompt),
      n: 1,
      size: "1024x1024",
    });
    res.json(out);
  } catch (err) {
    res.status(502).json({ error: `ai/image failed: ${err.message}` });
  }
});

const port = process.env.PORT || 4021;
app.listen(port, () =>
  console.log(
    `vapi-api listening on :${port} network=${NETWORK} facilitator=${facilitatorName} (${facilitatorUrl}) payTo=${PAY_TO} text=${TEXT_MODEL}`,
  ),
);
