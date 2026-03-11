const http = require("http");
const fs = require("fs");
const path = require("path");
const Stripe = require("stripe");

const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

const PORT = process.env.PORT || 3000;

/* ── Price mapping (Solara product ID → Stripe Price ID) ── */
const PRICE_MAP = {
  "rose-quartz-gua-sha": "price_1T9dWDEurnb23TrpomE0Hy5X",
  "led-therapy-mask": "price_1T9dWEEurnb23Trpo7ruCc4I",
  "mini-massage-gun": "price_1T9dWEEurnb23Trpe0tKsRZS",
  "ceramic-diffuser": "price_1T9dWFEurnb23TrpHPVoCwrl",
  "posture-corrector": "price_1T9dWFEurnb23Trp6zu2Oi75",
  "silk-sleep-mask": "price_1T9dWFEurnb23TrpYh4AIaIn"
};

/* ── MIME types ── */
const MIME = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "application/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

/* ── CORS headers ── */
function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

/* ── Read POST body ── */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      try { resolve(JSON.parse(data)); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

/* ── Static file server ── */
function serveStatic(req, res) {
  let filePath = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const fullPath = path.join(__dirname, filePath);

  // Security: prevent directory traversal
  if (!fullPath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const ext = path.extname(fullPath);
  const contentType = MIME[ext] || "application/octet-stream";

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      if (err.code === "ENOENT") {
        // SPA fallback — serve index.html
        fs.readFile(path.join(__dirname, "index.html"), (e2, c2) => {
          if (e2) { res.writeHead(500); res.end("Server error"); return; }
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(c2);
        });
      } else {
        res.writeHead(500);
        res.end("Server error");
      }
      return;
    }
    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  });
}

/* ── Server ── */
const server = http.createServer(async (req, res) => {
  setCors(res);

  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  /* ── Create Checkout Session ── */
  if (req.method === "POST" && req.url === "/api/checkout") {
    try {
      const body = await readBody(req);
      const { items } = body; // [{ id: "rose-quartz-gua-sha", quantity: 2 }, ...]

      if (!items || !Array.isArray(items) || items.length === 0) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Cart is empty" }));
        return;
      }

      // Build line items for Stripe
      const lineItems = [];
      for (const item of items) {
        const priceId = PRICE_MAP[item.id];
        if (!priceId) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: `Unknown product: ${item.id}` }));
          return;
        }
        lineItems.push({
          price: priceId,
          quantity: item.quantity || 1
        });
      }

      // Determine the origin for redirect URLs
      const origin = req.headers.origin || req.headers.referer || `http://localhost:${PORT}`;
      const baseUrl = origin.replace(/\/$/, "");

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        line_items: lineItems,
        shipping_address_collection: {
          allowed_countries: ["US", "AU", "CA", "GB", "NZ", "DE", "FR", "JP", "SG"]
        },
        success_url: `${baseUrl}/success.html?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/#products`,
        metadata: {
          source: "solara-store"
        }
      });

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ url: session.url }));
    } catch (err) {
      console.error("Checkout error:", err.message);
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  /* ── Fallback: serve static files ── */
  serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log(`Solara server running on http://localhost:${PORT}`);
});
