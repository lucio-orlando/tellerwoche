// Opens real recipe pages and shows how much of each can be read without AI. Saves nothing.
//   npm run import:try -- <link> <link> ...
import { connectTo, createSafeFetch, resolve } from "@/server/import/safe-fetch";
import { linkTable } from "./link-table";

const links = process.argv.slice(2);
if (links.length === 0) {
  console.error("Name at least one link: npm run import:try -- https://example.com/recipe");
  process.exit(1);
}

// With the checks of the app, but without its settings, so this also runs where no app is set up.
const fetch = createSafeFetch({ ownName: () => "localhost", resolve, connect: connectTo });
console.log(await linkTable(links, fetch));
