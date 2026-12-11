"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { useStore } from "./store-provider";
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    instagram: <><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor" stroke="none"/></>,
    youtube: <path fill="currentColor" stroke="none" fillRule="evenodd" d="M5 4h14a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Zm5 4v8l6-4-6-4Z"/>,
    email: <><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m3 6 9 7 9-7"/></>,
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 5 5" />
      </>
    ),
    cart: (
      <>
        <path d="M3 4h2l2 11h11l2-8H6M9 20h.01M17 20h.01" />
      </>
    ),
    arrow: <path d="m9 5-7 7 7 7M2 12h20" />,
    box: (
      <>
        <path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5" />
      </>
    ),
    orders: (
      <>
        <path d="M6 3h12v19l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6" />
      </>
    ),
    dashboard: (
      <>
        <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="7" r="3" />
        <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v2" />
      </>
    ),
    bell: (
      <>
        <path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 21h4" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    menu: <path d="M3 6h18M3 12h18M3 18h18" />,
    check: <path d="m4 12 5 5L20 6" />,
    upload: <path d="M12 16V2m-5 5 5-5 5 5M4 14v7h16v-7" />,
    external: <path d="M7 17 19 5M7 5h12v12" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 6v6l4 2" />
      </>
    ),
    payment: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20M6 15h3" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? paths.box}
    </svg>
  );
}
export function Notice() {
  const { notice, report } = useStore();
  return notice ? (
    <div className="notice" role="status" aria-live="polite">
      <span>{notice}</span>
      <span className="notice-progress" aria-hidden="true" key={notice} />
      <button aria-label="Dismiss notification" onClick={() => report("")}>
        ×
      </button>
    </div>
  ) : null;
}
const statusLabels: Record<string, string> = {
  PARTIALLY_PAID: "Deposit verified",
  PAID: "Payment verified",
  PROCESSING: "Preparing your item",
  READY_FOR_PICKUP: "Ready for campus pickup",
  COMPLETED: "Completed",
  SUBMITTED: "Awaiting review",
  VERIFIED: "Verified",
  REJECTED: "Proof needs correction",
  EXPIRED: "Payment window ended",
};
export function Badge({ value }: { value: string }) {
  return (
    <span className={`badge badge-${value.toLowerCase()}`}>
      {statusLabels[value] ?? value.replaceAll("_", " ")}
    </span>
  );
}
export function State({
  loading,
  fallback,
  error,
  empty,
  children,
  retry,
}: {
  loading?: boolean;
  fallback?: ReactNode;
  error?: string;
  empty?: boolean;
  children?: ReactNode;
  retry?: () => void;
}) {
  if (loading)
    return fallback ?? (
      <div className="empty" role="status">
        Loading…
      </div>
    );
  if (error)
    return (
      <div className="empty" role="alert">
        <p>{error}</p>
        {retry && (
          <button className="button-secondary" onClick={retry}>
            Try again
          </button>
        )}
      </div>
    );
  if (empty) return <div className="empty">No results yet.</div>;
  return <>{children}</>;
}
export function Pager({
  value,
  onPage,
  pageHref,
}: {
  value?: { page: number; pageSize: number; total: number; pageCount: number };
  onPage: (page: number) => void;
  pageHref?: (page: number) => string;
}) {
  if (!value) return null;
  const { page, pageSize, total, pageCount } = value;
  function pageControl(target: number, label: string, glyph: string, disabled: boolean) {
    return pageHref && !disabled
      ? <Link href={pageHref(target)} aria-label={label} scroll={false}>{glyph}</Link>
      : <button aria-label={label} disabled={disabled} onClick={() => onPage(target)}>{glyph}</button>;
  }
  return (
    <div className="pagination">
      <span>
        {total
          ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`
          : "0 results"}
      </span>
      <div>
        {pageControl(page - 1, "Previous page", "‹", page <= 1)}
        <span>
          {page} / {Math.max(1, pageCount)}
        </span>
        {pageControl(page + 1, "Next page", "›", page >= pageCount)}
      </div>
    </div>
  );
}
export function Stats({
  items,
}: {
  items: { label: string; value: ReactNode; note?: ReactNode }[];
}) {
  return (
    <div className="stat-grid">
      {items.map((i) => (
        <div className="stat-card" key={i.label}>
          <span>{i.label}</span>
          <strong>{i.value}</strong>
          {i.note && <small>{i.note}</small>}
        </div>
      ))}
    </div>
  );
}
export function StoreLayout({
  children,
  title,
  simple = false,
}: {
  children: ReactNode;
  title?: string;
  simple?: boolean;
}) {
  const { cart, user, ready, api, refreshAuth, report } = useStore();
  const pathname = usePathname(),
    router = useRouter();
  return (
    <div className={`store-shell ${simple ? "simple-page" : ""}`}>
      <header className="store-header">
        <div className="store-container header-inner">
          <div className="mobile-back">
            {pathname !== "/" && (
              <button aria-label="Go back" onClick={() => router.back()}>
                <Icon name="arrow" />
              </button>
            )}
          </div>
          <Link className="wordmark" href="/">
            EKRAF
            <span className="store-brand-affiliation">
              <img src="/bem-logo.png" width={24} height={24} alt="" />
              <small>BEM KM MIPA UGM</small>
            </span>
          </Link>
          <nav className="desktop-nav">
            <Link className={pathname === "/" ? "active" : ""} href="/">
              Shop
            </Link>
            <Link
              className={pathname === "/about" ? "active" : ""}
              href="/about"
            >
              About us
            </Link>
          </nav>
          <div className="header-actions">
            <Link className="announcement-nav-icon" href="/announcements" aria-label="Announcements" title="Announcements" aria-current={pathname === "/announcements" ? "page" : undefined}><Icon name="bell" /></Link>
            <Link
              className="cart-icon"
              href="/cart"
              aria-label={`Bag, ${cart.reduce((n, l) => n + l.quantity, 0)} items`}
            >
              <Icon name="cart" />
              {cart.length > 0 && (
                <span>{cart.reduce((n, l) => n + l.quantity, 0)}</span>
              )}
            </Link>
            <Link
              className="orders-nav-icon desktop-only"
              href="/orders"
              aria-label="My Orders"
              title="My Orders"
              aria-current={pathname === "/orders" ? "page" : undefined}
            >
              <Icon name="orders" />
            </Link>
            <Link className="desktop-only small" href="/account">My account</Link>
            {ready && user ? (
              <button
                className="desktop-only small"
                onClick={() =>
                  void api("/api/auth/logout", { method: "POST" })
                    .then(refreshAuth)
                    .catch((e) => report(e.message))
                }
              >
                Sign out
              </button>
            ) : (
              <Link className="desktop-only small" href="/sign-in">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>
      <Notice />
      <main>
        <TestEnvironmentBanner />
        <SessionFeedback />
        {title && (
          <div className="store-container page-heading">
            <h1>{title}</h1>
          </div>
        )}
        {children}
      </main>
      <div className="campus-doodle" aria-hidden="true" />
      <footer className="store-footer">
        <div className="store-container footer-inner">
          <Link className="wordmark" href="/">
            EKRAF
          </Link>
          <span>Official store of EKRAF BEM KM MIPA UGM</span>
          <nav>
            <Link href="/">Shop</Link>
            <Link href="/about">About</Link><Link href="/announcements">Announcements</Link>
          </nav>
          <small>© {new Date().getFullYear()} EKRAF BEM KM MIPA UGM</small>
        </div>
      </footer>
      {!simple && (
        <nav className="mobile-tabs" aria-label="Store navigation">
          {[
            ["/", "Shop", "box"],
            ["/orders", "My Orders", "orders"],
            ["/account", "Account", "users"],
          ].map(([href, label, icon]) => (
            <Link
              key={href}
              className={
                pathname === href || (href !== "/" && pathname.startsWith(href))
                  ? "active"
                  : ""
              }
              href={href}
            >
              <Icon name={icon} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
export function DateFilters({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (key: "from" | "to", value: string) => void;
}) {
  return (
    <div className="date-filters">
      <label>
        From
        <input
          type="date"
          value={from}
          onChange={(e) => onChange("from", e.target.value)}
        />
      </label>
      <label>
        To
        <input
          type="date"
          value={to}
          onChange={(e) => onChange("to", e.target.value)}
        />
      </label>
    </div>
  );
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar">
      {name
        .split(/\s+/)
        .map((x) => x[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()}
    </span>
  );
}

export function CustomerSupport({ orderId }: { orderId?: string }) {
  if (process.env.NEXT_PUBLIC_E2E_MODE === "true") return <span className="muted">Test environment: WhatsApp contact is disabled.</span>;
  const number = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || "6281287845351").replace(/[^0-9]/g, "");
  const message = orderId ? `Hello EKRAF, I need help with order ${orderId}.` : "Hello EKRAF, I need help with payment or campus pickup.";
  return number ? <a className="text-link" href={`https://wa.me/${number}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Contact EKRAF on WhatsApp</a> : <Link className="text-link" href="/about">Contact EKRAF</Link>;
}

export function TestEnvironmentBanner() {
  return process.env.NEXT_PUBLIC_E2E_MODE === "true" ? <div className="test-environment-banner" role="note">TEST STORE — simulated payments only. Do not send real money.</div> : null;
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [visible,setVisible]=useState(false);
  return <span className="password-field"><input {...props} aria-label={props["aria-label"] || "Password"} type={visible ? "text" : "password"} /><button type="button" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} onClick={()=>setVisible(!visible)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{visible && <path d="m3 3 18 18"/>}</svg></button></span>;
}

export function SessionFeedback() {
  const {sessionError,refreshAuth}=useStore();
  const [busy,setBusy]=useState(false);
  if(!sessionError&&!busy)return null;
  return <div className="form-error-summary session-feedback" role={busy ? "status" : "alert"}><p>{sessionError || "Loading your session…"}</p><button type="button" className="button-secondary" disabled={busy} onClick={async()=>{setBusy(true);try{await refreshAuth();}catch{}finally{setBusy(false);}}}>Retry session</button></div>;
}
