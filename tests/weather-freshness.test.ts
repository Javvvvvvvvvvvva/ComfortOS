import assert from "node:assert/strict";
import test from "node:test";
import { displayWeather, freshObservation } from "@/lib/weather/freshness";
import { WeatherService } from "@/lib/weather/service";
import { normalizeNwsAlertResponse, NwsWeatherProvider } from "@/lib/weather/providers/nwsWeatherProvider";
import { evaluateAlerts } from "@/lib/observability/alerts";

const point = { latitude: 45, longitude: -93 };
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function stations(ages: (number | null)[], missingTemperature = false) {
  const requests: number[] = [];
  const base = "https://api.weather.gov";
  const fetcher: typeof fetch = async input => {
    const url = String(input);
    if (url.includes("/points/")) return Response.json({properties:{
      observationStations: base + "/list", forecastHourly: base + "/hour",
    }});
    if (url.endsWith("/list")) {
      const features = [0, 1, 1, 2, 3, 4].map(i => ({
        id: base + "/stations/S" + i,
        geometry: {coordinates: [-93, 45 + [0, 0.03, 0.02, 0.06, 0.8][i]]},
      }));
      return Response.json({ features });
    }
    if (url.endsWith("/hour")) return Response.json({properties: {
      periods: [{ startTime: minutesAgo(20), temperature: 50, temperatureUnit: "F" }],
    }});
    if (url.includes("/alerts/")) return Response.json({features: []});
    const i = Number(url.match(/stations\/S(\d+)/)?.[1]);
    requests.push(i);
    const age = ages[i];
    return age == null ? new Response(null, { status: 503 }) : Response.json({properties: {
      timestamp: minutesAgo(age), temperature: { value: i === 0 && missingTemperature ? null : 5 },
    }});
  };
  return { service: new WeatherService(new NwsWeatherProvider({ fetcher })), requests };
}

test("NWS makes no extra observation request for a fresh local report", async () => {
  const {service, requests} = stations([11, 1, 1]);
  const b = await service.getWeatherBundle(point);
  assert.equal(b.current?.observationStationId, "S0");
  assert.equal(b.quality?.alertsAvailable, true);
  assert.deepEqual(requests, [0]);
});

test("late, unavailable, future and temperature-less reports fall back within a bounded radius", async () => {
  for (const age of [49, null, -12, 1]) {
    const {service, requests} = stations([age, 5, 16, 1, 1], age === 1);
    const b = await service.getWeatherBundle(point);
    assert.equal(b.current?.observationStationId, "S2");
    assert.equal(b.quality?.currentObservationFresh, true);
    assert.deepEqual(requests, [0, 2, 1]);
  }
});

test("stale or missing observations never become live, including when forecasts expire", async () => {
  const {service, requests} = stations([80, 92, null, 2, 1]);
  const b = await service.getWeatherBundle(point);
  assert.equal(b.current, null);
  assert.equal(b.quality?.currentObservationFresh, false);
  assert.ok((b.quality?.currentObservationAgeMinutes ?? 0) >= 80);
  assert.equal(displayWeather(b, Date.now()).forecast?.temperatureC, 10);
  const blended = { ...b, hourlyForecast: [{ timestamp: minutesAgo(-3), temperatureC: 20 },
    { timestamp: minutesAgo(57), temperatureC: 12 }] };
  assert.equal(displayWeather(blended, Date.now()).forecast?.temperatureC, 12);
  assert.equal(displayWeather(b, Date.now() + 80 * 60_000).forecast, undefined);
  assert.deepEqual(requests, [0, 2, 1]);
  assert.throws(() => normalizeNwsAlertResponse({}), /Malformed/);
});

test("cache ages readings on every hit and expires at the real observation deadline", async t => {
  t.mock.timers.enable({apis:["Date"], now: Date.now()});
  const {service, requests} = stations([44, 2, 5]);
  const b = await service.getWeatherBundle(point);
  t.mock.timers.tick(30_000);
  assert.equal((await service.getWeatherBundle(point)).quality?.currentObservationAgeMinutes, 44.5);
  assert.equal(requests.length, 1);
  t.mock.timers.tick(30_000);
  assert.equal(freshObservation(b.current, Date.now()), true);
  t.mock.timers.tick(1);
  assert.equal(displayWeather(b, Date.now()).current, null);
  await service.getWeatherBundle(point);
  assert.equal(requests.length, 2);
});

test("weather advisories and stale data are independent; no false failures on missing samples", () => {
  const report = (age: number, fresh?: boolean, available?: boolean) => ({
    timestamp: minutesAgo(age), service: "comfortos-web", event: "weather_complete",
    observationFresh: fresh, alertsAvailable: available, latencyMs: 100,
  });
  const older = report(4, false, true), late = report(3, false, false);
  assert.deepEqual(evaluateAlerts([late, older]).warnings,
    ["weather_alerts_unavailable", "weather_observations_delayed"]);
  assert.deepEqual(evaluateAlerts([older, report(2), report(1, false)]).warnings, []);
  assert.deepEqual(evaluateAlerts([report(1, true, true), late, older]).warnings, []);
  assert.deepEqual(evaluateAlerts([report(11, false), report(2, false)]).warnings, []);
});
