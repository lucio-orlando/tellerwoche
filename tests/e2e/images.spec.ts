import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { messages } from "@/messages";
import { picture } from "../pictures";
import { db } from "./db";
import { createHousehold, signIn } from "./household";

test("the browser keeps pictures of the household, and nobody else gets them", async ({ page, playwright, baseURL }) => {
  await createHousehold();
  await signIn({ page, t: messages.en });
  await page.waitForURL((url) => url.pathname !== "/login");

  const id = randomUUID();
  await db`insert into image (id, household_id) select ${id}, id from household`;
  const folder = join(process.env.DATA_DIR!, "images");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, `${id}.webp`), await picture().webp().toBuffer());

  const answer = await page.request.get(`/bilder/${id}`);
  expect(answer.status()).toBe(200);
  // The proxy forbids keeping pages, so only the running app shows what arrives.
  expect(answer.headers()).toMatchObject({
    "cache-control": "private, max-age=31536000, immutable",
    "content-type": "image/webp",
    "x-content-type-options": "nosniff",
  });
  expect(await sharp(await answer.body()).metadata()).toMatchObject({ width: 40, height: 20 });

  const stranger = await playwright.request.newContext({ baseURL });
  const refusal = await stranger.get(`/bilder/${id}`);
  expect([refusal.status(), refusal.headers()["cache-control"]]).toEqual([404, "no-store"]);
  await stranger.dispose();
});
