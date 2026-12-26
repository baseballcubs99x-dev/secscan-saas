import { NextResponse } from "next/server";
import { getSupabaseAdmin, getUserIdFromRequest } from "../../../../lib/supabase";
import { getStripe } from "../../../../lib/stripe";

/**
 * Permanently deletes the signed-in user's own account: cancels any Stripe
 * subscription on file, deletes their scans, then deletes the Supabase auth
 * user. Never touches any account but the caller's own — there is no
 * service-role bypass of the bearer-token check below.
 *
 * Scans are hard-deleted rather than anonymized (user_id set to null): a
 * scan's `report` column holds real findings about a scanned website,
 * potentially exposed secrets included (see CLAUDE.md's safety note). An
 * orphaned-but-intact scan row would keep that data around indefinitely
 * with no owner able to ask for its removal, which defeats the point of
 * letting someone delete their account.
 */
export async function POST(request: Request) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 501 });
  }

  // Cancel any Stripe subscription on file before deleting anything. Nothing
  // in the app writes to `subscriptions` yet (that lands with the re-scan
  // plan), so today this is normally a no-op — it's here so a future
  // subscription doesn't outlive the account that pays for it.
  const { data: subscriptions, error: subscriptionsError } = await supabase
    .from("subscriptions")
    .select("id, stripe_subscription_id, status")
    .eq("user_id", userId);

  if (subscriptionsError) {
    return NextResponse.json({ error: subscriptionsError.message }, { status: 500 });
  }

  const cancelable = (subscriptions ?? []).filter(
    (row) => row.status !== "canceled" && row.status !== "incomplete_expired"
  );

  if (cancelable.length > 0) {
    const stripe = getStripe();
    if (!stripe) {
      return NextResponse.json(
        { error: "Stripe isn't configured — can't confirm the subscription is canceled" },
        { status: 500 }
      );
    }
    for (const row of cancelable) {
      try {
        await stripe.subscriptions.cancel(row.stripe_subscription_id);
      } catch (error) {
        return NextResponse.json(
          { error: `Failed to cancel subscription ${row.stripe_subscription_id}: ${(error as Error).message}` },
          { status: 500 }
        );
      }
    }
  }

  const { error: scansError } = await supabase.from("scans").delete().eq("user_id", userId);
  if (scansError) {
    return NextResponse.json({ error: scansError.message }, { status: 500 });
  }

  // Scans made before signing in have no user_id, so the delete above misses
  // them even if this account later proved it owns the site.
  const { error: verifiedScansError } = await supabase
    .from("scans")
    .delete()
    .eq("verified_by", userId)
    .is("user_id", null);
  if (verifiedScansError) {
    return NextResponse.json({ error: verifiedScansError.message }, { status: 500 });
  }

  const { error: deleteUserError } = await supabase.auth.admin.deleteUser(userId);
  if (deleteUserError) {
    return NextResponse.json({ error: deleteUserError.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
