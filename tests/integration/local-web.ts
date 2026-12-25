import { createServer, type RequestListener } from "node:http";
import { type AddressInfo, isIP } from "node:net";
import { connectTo, type Network } from "@/server/import/safe-fetch";

export const PUBLIC_ADDRESS = "93.184.215.14";
/** Where this app is, which the import must not open. */
export const HOME_ADDRESS = "93.184.215.99";

/**
 * A website on this computer that the import takes for a public one. All names lead to it, and
 * `connections` lists the addresses that the import would have connected to.
 */
export async function startWebsite(answer: RequestListener) {
  const server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const connections: string[][] = [];
  const network: Network = {
    resolve: async () => [PUBLIC_ADDRESS],
    // An address and no name, so that tests which count lookups see only those of websites.
    ownName: () => HOME_ADDRESS,
    connect(addresses) {
      connections.push(addresses);
      const connect = connectTo(["127.0.0.1"]);
      // Without encryption, also for https, as there is no certificate for these names.
      return (options, done) => {
        // An address in the link needs no lookup, so it would be contacted for real.
        const hostname = isIP(options.hostname) ? "127.0.0.1" : options.hostname;
        connect({ ...options, hostname, protocol: "http:", port: String(port) }, done);
      };
    },
  };
  return {
    port,
    network,
    connections,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
