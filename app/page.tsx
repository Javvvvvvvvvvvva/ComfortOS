import { ComfortOSApp } from "@/components/ComfortOSApp";
import { publicMapToken } from "@/lib/map/tilePolicy";

export default function Home() {
  return <ComfortOSApp publicTileToken={publicMapToken()}
    allowAreaCheck={process.env.WALK_AREA_LOOKUP === "approved"} />;
}
