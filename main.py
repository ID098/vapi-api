"""vapi-api: paid x402 API (FastAPI, StorkHost entrypoint main.py).

Endpoints: GET /price/{symbol} $0.005, POST /ai/text $0.01, POST /ai/image $0.05.
Env: NETWORK (default eip155:8453), FACILITATOR_URL (default PayAI),
PAY_TO, ROUTER_API_KEY, TEXT_MODEL, IMAGE_MODEL, PORT.
"""
import os

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from x402 import x402ResourceServer
from x402.http import HTTPFacilitatorClient
from x402.http.middleware.fastapi import payment_middleware
from x402.mechanisms.evm.exact import ExactEvmServerScheme
from x402.schemas import FacilitatorConfig

PAY_TO = os.environ.get("PAY_TO", "0xb17a3CF0db9818e4E6C67da95AFcc643B5BC2352")
NETWORK = os.environ.get("NETWORK", "eip155:8453")
ROUTER_API_KEY = os.environ.get("ROUTER_API_KEY", "")
TEXT_MODEL = os.environ.get("TEXT_MODEL", "venice/claude-haiku-5-5")
IMAGE_MODEL = os.environ.get("IMAGE_MODEL", "venice/z-image-turbo")
ROUTER_BASE = "https://router.vapinetwork.ai/v1"

app = FastAPI(title="vapi-api", description="Paid x402 API: crypto prices, AI text, AI image")

facilitator = HTTPFacilitatorClient(
    FacilitatorConfig(url=os.environ.get("FACILITATOR_URL", "https://facilitator.payai.network"))
)
server = x402ResourceServer(facilitator)
server.register(NETWORK, ExactEvmServerScheme())

routes = {
    "GET /price/*": {
        "accepts": {"scheme": "exact", "payTo": PAY_TO, "price": "$0.005", "network": NETWORK},
        "description": "Crypto spot price in USD (e.g. /price/bitcoin)",
    },
    "POST /ai/text": {
        "accepts": {"scheme": "exact", "payTo": PAY_TO, "price": "$0.01", "network": NETWORK},
        "description": "AI text completion. Body: {prompt}",
    },
    "POST /ai/image": {
        "accepts": {"scheme": "exact", "payTo": PAY_TO, "price": "$0.05", "network": NETWORK},
        "description": "AI image generation. Body: {prompt}",
    },
}


@app.middleware("http")
async def x402_middleware(request, call_next):
    return await payment_middleware(routes, server)(request, call_next)


@app.get("/")
async def root():
    return {
        "service": "vapi-api",
        "endpoints": [
            {"route": "GET /price/{symbol}", "price": "$0.005"},
            {"route": "POST /ai/text", "price": "$0.01"},
            {"route": "POST /ai/image", "price": "$0.05"},
        ],
        "network": NETWORK,
        "payTo": PAY_TO,
    }


@app.get("/health")
async def health():
    return {"ok": True, "network": NETWORK}


@app.get("/price/{symbol}")
async def price(symbol: str):
    coin_id = symbol.lower()
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(
            "https://api.coingecko.com/api/v3/simple/price",
            params={"ids": coin_id, "vs_currencies": "usd"},
        )
    data = r.json()
    if coin_id not in data:
        return JSONResponse({"error": f"unknown symbol: {coin_id}"}, status_code=404)
    return {"symbol": coin_id, "usd": data[coin_id]["usd"], "source": "coingecko"}


async def router_post(path: str, payload: dict) -> JSONResponse:
    if not ROUTER_API_KEY:
        return JSONResponse({"error": "ROUTER_API_KEY not configured"}, status_code=503)
    async with httpx.AsyncClient(timeout=120) as client:
        r = await client.post(
            f"{ROUTER_BASE}{path}",
            json=payload,
            headers={"Authorization": f"Bearer {ROUTER_API_KEY}"},
        )
    return JSONResponse(r.json(), status_code=r.status_code)


@app.post("/ai/text")
async def ai_text(request: Request):
    body = await request.json()
    prompt = body.get("prompt")
    if not prompt:
        return JSONResponse({"error": "body {prompt} required"}, status_code=400)
    return await router_post("/chat/completions", {
        "model": TEXT_MODEL,
        "messages": [{"role": "user", "content": str(prompt)}],
        "max_tokens": 1000,
    })


@app.post("/ai/image")
async def ai_image(request: Request):
    body = await request.json()
    prompt = body.get("prompt")
    if not prompt:
        return JSONResponse({"error": "body {prompt} required"}, status_code=400)
    return await router_post("/images/generations", {
        "model": IMAGE_MODEL,
        "prompt": str(prompt),
    })


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "4021")))
