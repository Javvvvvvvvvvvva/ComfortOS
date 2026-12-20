import { NwsWeatherProvider } from "./providers/nwsWeatherProvider";
import { WeatherService } from "./service";

// One bounded, rounded-coordinate cache per warm worker. Only completed data
// crosses request boundaries; credentials and client weather are never inputs.
let shared: WeatherService | undefined;
export function serverWeather() {
  return shared ??= new WeatherService(new NwsWeatherProvider({
    baseUrl: process.env.WEATHER_BASE_URL,
    userAgent: process.env.WEATHER_USER_AGENT,
  }));
}
