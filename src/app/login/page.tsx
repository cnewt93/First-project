import Link from "next/link";
import { siteViewerForPage } from "@/lib/customer-session";
import { CustomerLogout } from "../customer-logout";
import { CustomerLogin } from "./customer-login";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const viewer = await siteViewerForPage();
  if (viewer?.kind !== "customer") return <CustomerLogin />;
  return (
    <section className="mx-auto max-w-md rounded-2xl border border-line bg-card p-6">
      <p className="text-sm text-muted">Customer account</p>
      <h1 className="mt-1 text-2xl font-semibold">You are logged in</h1>
      <p className="mt-3 break-words text-muted">Logged in as {viewer.email}.</p>
      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        <Link className="rounded-lg bg-accent px-4 py-2 text-accent-ink" href="/catalog">
          Open catalog
        </Link>
        <CustomerLogout className="rounded-lg border border-line px-4 py-2" />
      </div>
    </section>
  );
}
