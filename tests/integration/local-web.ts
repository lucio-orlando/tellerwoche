import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { connectTo, type Network } from "@/server/import/safe-fetch";

export const PUBLIC_ADDRESS = "93.184.215.14";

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
    connect(addresses) {
      connections.push(addresses);
      const connect = connectTo(["127.0.0.1"]);
      // Without encryption, also for https, as there is no certificate for these names.
      return (options, done) => connect({ ...options, protocol: "http:", port: String(port) }, done);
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
