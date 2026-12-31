import Link from "next/link";
import { siteViewerForPage } from "@/lib/customer-session";
import { CustomerLogout } from "../customer-logout";
import { AuthCard } from "../ui";
import { CustomerLogin } from "./customer-login";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const viewer = await siteViewerForPage();
  if (viewer?.kind !== "customer") return <CustomerLogin />;
  return (
    <AuthCard>
      <h1 className="headline-sm">You are logged in</h1>
      <p className="mt-3 break-words text-muted">Logged in as {viewer.email}.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link className="btn" href="/catalog">
          Open catalog
        </Link>
        <CustomerLogout className="btn btn-quiet" />
      </div>
    </AuthCard>
  );
}
