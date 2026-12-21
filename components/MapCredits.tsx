"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Info, X } from "lucide-react";
import { mapCredits } from "@/lib/map/basemap";

function Credit({ link }: { link: readonly [string, string] }) {
  return <a href={link[1]} target="_blank" rel="noopener noreferrer">{link[0]}</a>;
}

export function MapCredits({ extra, loaded }: { extra?: string; loaded: boolean }) {
  const [intro, setIntro] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();

  useEffect(() => {
    const sheet = dialog.current;
    if (!sheet) return;
    if ("closedBy" in sheet) {
      sheet.closedBy = "any";
      return;
    }
    // Older WebKit lacks native light dismissal. Backdrop clicks target the dialog itself.
    const dismissBackdrop = (event: MouseEvent) => {
      if (event.target === sheet) sheet.close();
    };
    sheet.addEventListener("click", dismissBackdrop);
    return () => sheet.removeEventListener("click", dismissBackdrop);
  }, []);

  useEffect(() => {
    // OSM attribution must be visible at startup, not just discoverable in a menu.
    if (!loaded || !intro) return;
    let timer: number;
    const start = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => setIntro(false), 5000);
    };
    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", start);
    };
  }, [loaded, intro]);

  return (
    <div className="map-credits" data-intro={intro}>
      <a href={mapCredits.home} target="_blank" rel="noopener noreferrer">
        <picture>
          <img src={mapCredits.logo} alt="Mapbox" width={800} height={180} />
        </picture>
      </a>
      <span>
        <span className="map-rights">
          <Credit link={mapCredits.mapbox} />
          <Credit link={mapCredits.osm} />
        </span>
        <span className="map-sources">
          <Credit link={mapCredits.buildings} />
          {extra?.trim()}
        </span>
        <Credit link={mapCredits.feedback} />
      </span>
      <button type="button" title="Map credits" aria-label="Map credits" aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        <Info size={21} aria-hidden="true" />
      </button>
      <dialog ref={dialog} aria-labelledby={title} className="credit-sheet">
        <div>
          <header>
            <h2 id={title}>Map credits</h2>
            <button type="button" aria-label="Close map credits" onClick={() => dialog.current?.close()}>
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          <Credit link={mapCredits.mapbox} />
          <Credit link={mapCredits.osm} />
          <Credit link={mapCredits.buildings} />
          {extra?.trim()}
          <Credit link={mapCredits.feedback} />
        </div>
      </dialog>
    </div>
  );
}
