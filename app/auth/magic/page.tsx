import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { redeemLinkAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

/**
 * Landing page for emailed links. Redeeming needs a click (POST), so email
 * security scanners that pre-open links can't use up the one-time token.
 */
export default function MagicLinkPage({ searchParams }: { searchParams: { token?: string; next?: string } }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <Logo tone="dark" />
      <h1 className="mt-10 text-[34px] font-bold leading-[1.15] tracking-[-0.02em] text-ink">Welcome to Boldly OS</h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">Boldly Media&rsquo;s workspace for reviewing and approving your work.</p>
      {searchParams.token ? (
        <form action={redeemLinkAction} className="mt-8">
          <input type="hidden" name="token" value={searchParams.token} />
          <input type="hidden" name="next" value={searchParams.next ?? "/"} />
          <Button type="submit" size="lg" className="h-11 px-8">
            Continue to Boldly OS
          </Button>
        </form>
      ) : (
        <p className="mt-8 text-sm text-destructive">This link is incomplete. Request a new one from the sign-in page.</p>
      )}
    </div>
  );
}
