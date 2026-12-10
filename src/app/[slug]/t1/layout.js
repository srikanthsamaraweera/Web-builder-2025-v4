import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const routeParams = await params;
  const rawSlug = Array.isArray(routeParams?.slug)
    ? routeParams.slug[0]
    : routeParams?.slug;
  const slug = typeof rawSlug === "string" ? rawSlug.trim() : "";

  if (!slug) {
    return { title: "Business page", robots: { index: false, follow: false } };
  }

  try {
    const { data: site } = await supabaseAdmin
      .from("sites")
      .select("title, description, status, owner")
      .eq("slug", slug)
      .maybeSingle();
    const { data: owner } = site?.owner
      ? await supabaseAdmin
          .from("profiles")
          .select("subscription_status, paid_until, role")
          .eq("id", site.owner)
          .maybeSingle()
      : { data: null };
    const active =
      String(owner?.role || "").trim().toUpperCase() === "ADMIN" ||
      (["active", "trialing", "past_due"].includes(
        String(owner?.subscription_status || "").toLowerCase(),
      ) &&
      owner?.paid_until &&
      new Date(owner.paid_until).getTime() > Date.now());
    const publiclyVisible = Boolean(active) && site?.status !== "REJECTED";
    const approved = site?.status === "APPROVED" && Boolean(active);

    return {
      title: publiclyVisible && site?.title ? site.title : "Business page",
      description:
        publiclyVisible && site?.description
          ? site.description
          : "Local business page",
      robots: {
        index: approved,
        follow: approved,
        googleBot: { index: approved, follow: approved },
      },
    };
  } catch {
    return { title: "Business page", robots: { index: false, follow: false } };
  }
}

export default function BusinessPageLayout({ children }) {
  return children;
}
