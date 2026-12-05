"use client";

import { useEffect, useState } from "react";
import { loadUnreviewed, type Unreviewed } from "@/lib/vorsorge/unreviewed";

/** undefined while loading; null when there is no url. */
export function useUnreviewed<T>(url: string | null): Unreviewed<T> | undefined | null {
  const [state, setState] = useState<{ url: string | null; value: Unreviewed<T> | undefined }>({ url, value: undefined });
  useEffect(() => {
    if (!url) return;
    let alive = true;
    void loadUnreviewed<T>(url).then((value) => {
      if (alive) setState({ url, value });
    });
    return () => {
      alive = false;
    };
  }, [url]);
  if (!url) return null;
  return state.url === url ? state.value : undefined;
}
