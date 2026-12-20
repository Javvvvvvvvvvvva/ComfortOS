export const EXHIBITION_ORIGIN = "https://ahhway.javacoding2022.chatgpt.site";
export const MAP_HOME = "https://ahhway.com/";

// Never forward the incoming query, fragment, or an untrusted return URL.
export function mapLanding(location: Pick<URL, "origin" | "pathname">) {
  return location.origin === EXHIBITION_ORIGIN && location.pathname === "/" ? MAP_HOME : null;
}
