"use client";

import { useEffect } from "react";
import { mapLanding } from "@/lib/map/mapOrigin";

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!mapLanding(window.location) && "serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // The web app remains fully usable when service workers are unavailable.
      });
    }
  }, []);

  return null;
}
