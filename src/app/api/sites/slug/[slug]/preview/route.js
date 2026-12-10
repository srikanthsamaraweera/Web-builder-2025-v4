import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { createSiteAssetUrls } from "@/lib/siteAssetUrls";

export const dynamic = "force-dynamic";

function sanitizeSite(site, includePrivateDetails) {
  if (!site) return null;
  const { owner, content_json, ...rest } = site;
  if (includePrivateDetails) {
    return { owner, content_json, ...rest };
  }
  const safeContent =
    content_json && typeof content_json === "object"
      ? (() => {
          const { moderation_comment: _moderationComment, ...publicContent } =
            content_json;
          return publicContent;
        })()
      : content_json;
  return { content_json: safeContent, ...rest };
}

function isPaidUntilActive(value) {
  if (!value) return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && time > Date.now();
}

export async function GET(request, { params }) {
  try {
    const routeParams = await params;
    const rawSlug = Array.isArray(routeParams?.slug) ? routeParams.slug[0] : routeParams?.slug;
    const slug = (rawSlug || "").trim();
    if (!slug) {
      return Response.json({ error: "missing_slug" }, { status: 400 });
    }

    const { data: site, error } = await supabaseAdmin
      .from("sites")
      .select(
        "id, owner, status, title, description, slug, content_json, logo, hero, gallery"
      )
      .eq("slug", slug)
      .maybeSingle();

    if (error) {
      console.error("preview fetch failed", error);
      return Response.json({ error: "load_failed" }, { status: 500 });
    }

    if (!site) {
      return Response.json({ error: "not_found" }, { status: 404 });
    }

    let ownerProfile = null;
    let ownerActive = false;
    let unavailableReason = "publishing_inactive";

    if (site.owner) {
      const { data: ownerData, error: ownerErr } = await supabaseAdmin
        .from("profiles")
        .select("id, paid_until, subscription_status, role, trial_used_at")
        .eq("id", site.owner)
        .maybeSingle();

      if (ownerErr) {
        console.error("preview owner profile fetch failed", ownerErr);
      } else if (ownerData) {
        ownerProfile = {
          id: ownerData.id ?? null,
          paid_until: ownerData.paid_until ?? null,
          trial_used_at: ownerData.trial_used_at ?? null,
        };
        ownerActive =
          String(ownerData.role || "").trim().toUpperCase() === "ADMIN" ||
          (["active", "trialing", "past_due"].includes(
            String(ownerData.subscription_status || "").toLowerCase(),
          ) && isPaidUntilActive(ownerData.paid_until));
        unavailableReason =
          !ownerData.subscription_status && !ownerData.trial_used_at
            ? "publishing_not_started"
            : "publishing_inactive";
      }
    }

    const authHeader = request.headers.get("authorization") || request.headers.get("Authorization");
    const token = authHeader?.toLowerCase().startsWith("bearer ") ? authHeader.slice(7) : null;
    let isSiteOwner = false;
    let isAdminViewer = false;

    if (token) {
      const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
      const viewerId = !userErr ? userData?.user?.id : null;
      isSiteOwner = Boolean(viewerId && viewerId === site.owner);
      if (viewerId) {
        const { data: viewerProfile } = await supabaseAdmin.from("profiles").select("role").eq("id", viewerId).maybeSingle();
        isAdminViewer = viewerProfile?.role === "ADMIN";
      }
    }

    const isRejected = site.status === "REJECTED";
    const canViewPrivate = isSiteOwner || isAdminViewer;

    if (ownerActive && !isRejected) {
      const assetUrls = await createSiteAssetUrls(site);
      return Response.json({
        site: sanitizeSite(site, canViewPrivate),
        assetUrls,
        ownerActive,
        ownerProfile: isSiteOwner ? ownerProfile : null,
        isSiteOwner,
      });
    }

    if (!token || !canViewPrivate) {
      return Response.json(
        {
          error: "forbidden",
          reason: isRejected ? "site_rejected" : unavailableReason,
        },
        { status: 403 },
      );
    }

    const assetUrls = await createSiteAssetUrls(site);
    return Response.json({
      site: sanitizeSite(site, canViewPrivate),
      assetUrls,
      ownerProfile,
      ownerActive,
      isSiteOwner,
    });
  } catch (err) {
    console.error("preview slug endpoint error", err);
    return Response.json({ error: "unexpected" }, { status: 500 });
  }
}

