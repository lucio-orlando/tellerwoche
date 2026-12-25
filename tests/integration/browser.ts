import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { cookieName, sessionCookies } from "@/server/cookies";
import { type MemberCtx, requireMember } from "@/server/ctx";
import type { Tokens } from "@/server/session";
import { type Cookie, setActiveRequest } from "./next-headers";

/** A device with its own cookies. Test files replace next/headers with ./next-headers. */
export class Browser {
  jar = new Map<string, string>();
  acceptLanguage = "";

  constructor(
    readonly address = "203.0.113.200",
    readonly userAgent = "Test browser",
  ) {}

  get headers() {
    return new Headers({
      "x-forwarded-for": this.address,
      "user-agent": this.userAgent,
      "accept-language": this.acceptLanguage,
    });
  }

  store = (cookies: Cookie[]) => {
    for (const { name, value, maxAge } of cookies) {
      if (maxAge === 0) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  };

  signIn(tokens: Tokens) {
    this.store(sessionCookies(tokens));
    return this.member();
  }

  /** Runs server code as if this browser had sent the request. */
  async run<T>(work: () => Promise<T>): Promise<T> {
    setActiveRequest(this);
    return work();
  }

  member = (): Promise<MemberCtx> => this.run(requireMember);

  /** Sends a request through the proxy and keeps the cookies it sets. */
  async request(path = "/", { method = "GET", headers = {} }: { method?: string; headers?: HeadersInit } = {}) {
    const cookie = [...this.jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const request = new NextRequest(`http://localhost:3000${path}`, {
      method,
      headers: { cookie, ...Object.fromEntries(new Headers(headers)) },
    });
    const response = await proxy(request);
    const set = response.cookies.getAll();
    this.store(set);
    return { response, set: set.map(({ name }) => name), forwarded: request.cookies };
  }

  /** Forgets the access token, as browsers do when it expires. */
  loseAccessToken() {
    this.jar.delete(cookieName("access_token"));
  }
}
