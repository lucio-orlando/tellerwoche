import { currentMember } from "@/server/ctx";

/** Whether somebody is signed in, for a page that would lose what was typed on the way to the login. */
export async function GET(): Promise<Response> {
  return new Response(null, { status: (await currentMember()) ? 204 : 401 });
}
