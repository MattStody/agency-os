"use client";

import { Bell, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { ClientSwitcher, type SwitcherClient } from "./client-switcher";
import { UserMenu } from "./user-menu";

export interface NavItem {
  id: string;
  name: string;
  path: string;
  scope: "client" | "global";
  status: "live" | "beta" | "planned";
  icon: ReactNode;
}

export interface SidebarProps {
  clients: SwitcherClient[];
  fallbackSlug: string | null;
  sections: { label: string; items: NavItem[] }[];
  user: { name: string | null; email: string; roleLabel: string };
  unread: number;
}

export function Sidebar(props: SidebarProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-surface px-4 md:hidden">
        <Link href="/" aria-label="Boldly OS home">
          <Logo />
        </Link>
        <span className="flex items-center gap-1">
        <NotificationBell unread={props.unread} />
        <button
          onClick={() => setOpen((o) => !o)}
          className="rounded-lg p-2 text-ink hover:bg-hover"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
        </span>
      </div>
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col border-r bg-surface text-ink transition-transform md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <SidebarBody {...props} pathname={pathname} />
      </aside>
      {open && (
        <div className="fixed inset-0 z-30 bg-ink/30 md:hidden" onClick={() => setOpen(false)} aria-hidden />
      )}
    </>
  );
}

function NotificationBell({ unread }: { unread: number }) {
  return (
    <Link
      href="/notifications"
      aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      className="relative flex h-9 w-9 items-center justify-center rounded-full bg-chip text-ink outline-none transition hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Bell className="h-[18px] w-[18px]" />
      {unread > 0 && (
        <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger-dot px-1 text-[11px] font-semibold text-white ring-2 ring-chip">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}

function SidebarBody({ clients, fallbackSlug, sections, user, pathname, unread }: SidebarProps & { pathname: string }) {
  const routeSlug = pathname.match(/^\/c\/([^/]+)/)?.[1] ?? null;
  const knownFallback = clients.some((c) => c.slug === fallbackSlug) ? fallbackSlug : null;
  const slug = routeSlug ?? knownFallback ?? clients[0]?.slug ?? null;

  const hrefFor = (item: NavItem) =>
    item.scope === "client" ? (slug ? `/c/${slug}${item.path ? `/${item.path}` : ""}` : null) : `/${item.path}`;

  const isActive = (href: string | null, item: NavItem) => {
    if (!href) return false;
    if (item.scope === "client" && item.path === "") return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      <div className="flex h-16 shrink-0 items-center justify-between pl-5 pr-3">
        <Link href="/" aria-label="Boldly OS home" className="rounded outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Logo />
        </Link>
        <NotificationBell unread={unread} />
      </div>
      <div className="px-3 pb-2">
        <ClientSwitcher clients={clients} currentSlug={slug} />
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-2 py-3" aria-label="Main">
        {sections
          .filter((s) => s.items.length > 0)
          .map((section) => (
            <div key={section.label}>
              <p className="mb-1.5 px-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                {section.label}
              </p>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const href = hrefFor(item);
                  const active = isActive(href, item);
                  const inner = (
                    <>
                      <span className={cn("shrink-0 [&>svg]:h-[17px] [&>svg]:w-[17px]", active ? "text-brand" : "text-muted-foreground")}>
                        {item.icon}
                      </span>
                      <span className="flex-1 truncate">{item.name}</span>
                      {item.status === "planned" && (
                        <span className="rounded-full bg-chip px-2 py-px text-[12px] font-medium text-muted-foreground">
                          Soon
                        </span>
                      )}
                      {item.status === "beta" && (
                        <span className="rounded-full bg-brand-tint px-2 py-px text-[12px] font-semibold text-brand">
                          Beta
                        </span>
                      )}
                    </>
                  );
                  const cls = cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] leading-5 outline-none transition focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "bg-brand-nav font-semibold text-brand" : "text-ink hover:bg-hover",
                    item.status === "planned" && !active && "text-muted-foreground"
                  );
                  return (
                    <li key={item.id}>
                      {href ? (
                        <Link href={href} className={cls} aria-current={active ? "page" : undefined}>
                          {inner}
                        </Link>
                      ) : (
                        <span className={cn(cls, "cursor-not-allowed opacity-50")} title="Select a client first">
                          {inner}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
      </nav>
      <div className="border-t p-2">
        <UserMenu {...user} />
      </div>
    </>
  );
}
