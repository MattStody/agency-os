import { inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { getAccess } from "@/lib/auth/session";
import { isDemoLoginEnabled } from "@/lib/auth/demo";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { DEMO_IDS, demoUsers } from "@/db/seed/data";
import { ROLE_LABELS } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestSignInLinkAction, signInAsDemoUser } from "./actions";
import { GoogleSignInButton } from "./google-sign-in-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: { next?: string; error?: string; sent?: string };
}) {
  const next = searchParams.next?.startsWith("/") && !searchParams.next.startsWith("//") ? searchParams.next : "/";
  if (await getAccess()) redirect(next);
  // Google sign-in is optional; email links work for staff and clients alike.
  const googleEnabled = process.env.GOOGLE_SIGN_IN === "true";

  const demoEnabled = isDemoLoginEnabled();
  let demoChoices: typeof demoUsers = [];
  if (demoEnabled) {
    const present = await getDb()
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, Object.values(DEMO_IDS.users)));
    const ids = new Set(present.map((p) => p.id));
    demoChoices = demoUsers.filter((u) => ids.has(u.id));
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <Logo className="mb-6 scale-125" />
      <div className="w-full max-w-[400px] rounded-xl border bg-surface p-6">
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] text-ink">Sign in to Boldly OS</h1>
          <p className="mt-1 text-sm text-muted-foreground">We&rsquo;ll email you a link to sign in. No password needed.</p>

          {searchParams.error && (
            <p role="alert" className="mt-6 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {searchParams.error}
            </p>
          )}

          <div className="mt-5">
            {searchParams.sent ? (
              <div role="status" className="rounded-lg bg-accent px-4 py-4 text-sm">
                <p className="font-medium text-foreground">Check your inbox</p>
                <p className="mt-1 text-muted-foreground">
                  If <span className="font-medium text-foreground">{searchParams.sent}</span> has access to Boldly OS, a sign-in link is on its
                  way. It expires in 30 minutes.
                </p>
                <a href={`/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`} className="mt-3 inline-block text-primary underline">
                  Use a different email
                </a>
              </div>
            ) : (
              <form action={requestSignInLinkAction} className="space-y-3">
                <input type="hidden" name="next" value={next} />
                <label htmlFor="email" className="sr-only">
                  Email
                </label>
                <Input id="email" name="email" type="email" required autoComplete="email" placeholder="you@company.com" className="h-11" />
                <Button type="submit" size="lg" className="h-11 w-full">
                  Email me a sign-in link
                </Button>
              </form>
            )}
            {googleEnabled && (
              <>
                <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
                </div>
                <GoogleSignInButton nextPath={next} />
              </>
            )}
          </div>

          {demoEnabled && demoChoices.length > 0 && (
            <div className="mt-6 border-t pt-5">
              <div className="mb-3 text-[13px] font-semibold text-muted-foreground">
                Demo accounts
              </div>
              <ul className="space-y-2">
                {demoChoices.map((u) => (
                  <li key={u.id}>
                    <form action={signInAsDemoUser}>
                      <input type="hidden" name="userId" value={u.id} />
                      <input type="hidden" name="next" value={next} />
                      <button
                        type="submit"
                        className="flex w-full items-center justify-between rounded-lg border bg-surface px-4 py-2.5 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>
                          <span className="block text-sm font-medium text-foreground">{u.name}</span>
                          <span className="block text-xs text-muted-foreground">{u.title}</span>
                        </span>
                        <span className="text-xs font-medium text-primary">{ROLE_LABELS[u.role]}</span>
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">
                Demo sign-in is on because <code>DEMO_LOGIN=true</code>. It&rsquo;s always off in production.
              </p>
            </div>
          )}
      </div>
      <p className="mt-6 text-xs text-muted-foreground">Boldly Media · Hamilton, ON</p>
    </div>
  );
}
