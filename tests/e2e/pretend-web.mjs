// Loaded into the built app by import.spec.ts, before anything else. The app then takes the website of
// the test for one on the internet: all its checks run as usual, and only the last step, the lookup and
// the connection, leads to this computer. No test ever asks a real website.
import dns from "node:dns/promises";
import net from "node:net";

const PUBLIC_ADDRESS = "93.184.215.14";
const isPretended = (host) => typeof host === "string" && host.endsWith(".example");

// All other names stay unknown, also the app's own, whose address must not be the one of the website.
dns.Resolver.prototype.resolve4 = async (host) => {
  if (!isPretended(host)) throw new Error("ENOTFOUND");
  return [PUBLIC_ADDRESS];
};
dns.Resolver.prototype.resolve6 = async () => [];

const { connect } = net;
net.connect = (options, ...rest) =>
  isPretended(options?.host)
    ? connect({ host: "127.0.0.1", port: Number(process.env.PRETENDED_WEB_PORT) }, ...rest)
    : connect(options, ...rest);
