// Older clients must refresh instead of relaying Mapbox content through the Worker.
export function GET() {
  return Response.json({ error: "Map endpoint retired. Refresh the page." }, {
    status: 410, headers: { "Cache-Control": "private, no-store" },
  });
}
