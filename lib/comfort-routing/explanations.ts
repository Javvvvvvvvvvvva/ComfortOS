import type { AnalyzedRouteCandidate } from "@/lib/comfort-routing/types";
import type { ShadeAnalysisResult } from "@/lib/environment/shade/types";

type ShadeEvidence = Pick<ShadeAnalysisResult, "status" | "summary"> | null | undefined;

// The model divides shaded length by the entire route, including unknown lengths.
// Its complement is not an observation of sunshine.
export function describeShade(analysis: ShadeEvidence) {
  if (analysis?.status === "night") {
    return { ratio: null, title: "Night at departure", detail: "Building shade not assessed." };
  }
  const s = analysis?.summary;
  if (analysis?.status !== "available" || !s ||
      ![s.analyzedMeters, s.unknownMeters, s.confidence, s.shadeRatio].every(Number.isFinite) ||
      s.analyzedMeters <= 0 || s.unknownMeters < 0 || Math.round(s.confidence * 100) <= 0 ||
      s.confidence > 1 || s.shadeRatio < 0 || s.shadeRatio > 1) {
    return { ratio: null, title: "Shade unknown", detail: "Not enough building data along this walk." };
  }
  if (s.unknownMeters > 0) {
    const gap = s.unknownMeters < 1 ? "<1" : Math.round(s.unknownMeters);
    return { ratio: null, title: "Partial shade data", detail: `${gap} m unassessed. Sidewalk shade unknown.` };
  }
  return {
    ratio: s.shadeRatio,
    title: s.shadeRatio === 0 ? "No building shade detected" :
      `About ${Math.round(s.shadeRatio * 100) || "<1"}% of the route line in shade`,
    detail: `Model confidence ${Math.round(s.confidence * 100)}%. Sidewalk shade unknown.`,
  };
}

export type RouteExplanation = {
  label: string;
  priority: number;
};

export const ROUTE_EXPLANATION_THRESHOLDS = {
  environmentalReductionRatio: 0.08,
  windReductionMps: 0.35,
  headwindReductionMps: 0.25,
  shadeDifferenceRatio: 0.12,
};

export function explainComfortRoute({
  fastest,
  comfort,
}: {
  fastest: AnalyzedRouteCandidate;
  comfort: AnalyzedRouteCandidate;
}): RouteExplanation[] {
  const explanations: RouteExplanation[] = [];
  const environmentalReduction = comfort.metrics.environmentalCostReductionRatio;
  if (environmentalReduction >= ROUTE_EXPLANATION_THRESHOLDS.environmentalReductionRatio) {
    explanations.push({
      label: `${Math.round(environmentalReduction * 100)}% lower environmental exposure`,
      priority: 50 + environmentalReduction * 100,
    });
  }

  const fastestWind = fastest.windAnalysis?.summary.averageEstimatedExposureMps;
  const comfortWind = comfort.windAnalysis?.summary.averageEstimatedExposureMps;
  if (fastestWind !== undefined && comfortWind !== undefined) {
    const windReduction = fastestWind - comfortWind;
    if (windReduction >= ROUTE_EXPLANATION_THRESHOLDS.windReductionMps) {
      explanations.push({
        label: `${Math.round((windReduction / Math.max(0.1, fastestWind)) * 100)}% lower estimated wind exposure`,
        priority: 40 + windReduction,
      });
    }
  }

  const fastestHeadwind = fastest.windAnalysis?.summary.averageHeadwindMps;
  const comfortHeadwind = comfort.windAnalysis?.summary.averageHeadwindMps;
  if (fastestHeadwind !== undefined && comfortHeadwind !== undefined) {
    const headwindReduction = fastestHeadwind - comfortHeadwind;
    if (headwindReduction >= ROUTE_EXPLANATION_THRESHOLDS.headwindReductionMps) {
      explanations.push({
        label: "Less headwind",
        priority: 30 + headwindReduction,
      });
    }
  }

  const fastestShade = describeShade(fastest.shadeAnalysis).ratio;
  const comfortShade = describeShade(comfort.shadeAnalysis).ratio;
  if (fastestShade !== null && comfortShade !== null) {
    const shadeDifference = comfortShade - fastestShade;
    if (Math.abs(shadeDifference) >= ROUTE_EXPLANATION_THRESHOLDS.shadeDifferenceRatio) {
      explanations.push({
        label: shadeDifference < 0 ? "Less estimated building shade" : "More estimated building shade",
        priority: 20 + Math.abs(shadeDifference),
      });
    }
  }

  return explanations.sort((left, right) => right.priority - left.priority).slice(0, 3);
}
