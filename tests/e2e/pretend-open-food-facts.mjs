// Loaded into every app that the browser tests start, before anything else. What the app wants to ask Open Food
// Facts is answered here, in the app's own process, so that no test ever asks the real one.
import { createServer } from "node:http";
import net from "node:net";
import tls from "node:tls";

const HOST = "world.openfoodfacts.org";

/** By barcode. All others are unknown. The names are used in scan.spec.ts. */
const PRODUCTS = {
  7610000090012: {
    product_name: "Haferflocken", quantity: "500 g",
    nutriments: { "energy-kcal_100g": 372, proteins_100g: 13.5, fat_100g: 7, carbohydrates_100g: 58.7 },
  },
  7610000090029: {
    product_name: "Kichererbsen-Aufstrich <b>Curry</b>", quantity: "",
    nutriments: { "energy-kcal_100g": 245.5, proteins_100g: 8.1, carbohydrates_100g: 12 },
  },
};
/** The service is in trouble for these. */
const FAILING = new Set(["7610000090036"]);

const service = createServer((request, response) => {
  const code = request.url.match(/\/product\/(\d+)/)?.[1];
  const product = PRODUCTS[code];
  response.statusCode = FAILING.has(code) ? 503 : product ? 200 : 404;
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(product ? { status: 1, product } : { status: 0 }));
});
await new Promise((listening) => service.listen(0, "127.0.0.1", listening));
service.unref();

// Without encryption, as this has no certificate for the name. Whoever connects waits for "secureConnect".
const { connect } = tls;
tls.connect = (options, ...rest) => {
  if (options?.host !== HOST && options?.servername !== HOST) return connect(options, ...rest);
  const socket = net.connect({ host: "127.0.0.1", port: service.address().port });
  socket.once("connect", () => socket.emit("secureConnect"));
  return socket;
};

// And if the app ever connects in another way, it fails instead of reaching the real one.
const open = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const [options] = args.flat();
  if (options?.host === HOST) throw new Error("A test must not ask the real Open Food Facts");
  return open.apply(this, args);
};
