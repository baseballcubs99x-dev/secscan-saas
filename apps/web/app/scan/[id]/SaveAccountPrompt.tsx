"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getSupabaseBrowser } from "../../../lib/supabaseBrowser";
import { color, radius } from "../../../lib/theme";

/**
 * Offers account creation only once the free result is already on screen —
 * never before it. Signing up is never required to see a scan's result
 * (see issue #52's "sign-up before the check" discussion); this is the
 * softer alternative: show the value first, then offer to save it.
 */
export default function SaveAccountPrompt() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const supabase = getSupabaseBrowser();
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setShow(!data.session));
  }, []);

  if (!show) return null;

  return (
    <div
      style={{
        marginTop: 24,
        padding: "16px 20px",
        background: color.panel,
        borderRadius: radius.lg,
        fontSize: 16,
        color: color.soft,
      }}
    >
      Want to find this report again later?{" "}
      <Link href="/account" style={{ color: color.ink }}>
        Create a free account
      </Link>{" "}
      to save it — this result stays here either way.
    </div>
  );
}
