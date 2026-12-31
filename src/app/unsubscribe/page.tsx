import type { Metadata } from "next";
import { Unsubscribe } from "./unsubscribe";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Order status emails",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function UnsubscribePage() {
  return <Unsubscribe />;
}
