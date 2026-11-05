const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";

export const OPEN_METEO_SOURCE = {
  name: "Open-Meteo",
  url: "https://open-meteo.com/",
};

export class WeatherProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WeatherProviderError";
  }
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function objectAt(parent: JsonObject, key: string): JsonObject {
  const value = parent[key];
  if (!isObject(value)) {
    throw new WeatherProviderError("The weather provider returned incomplete data.");
  }
  return value;
}

function numberAt(parent: JsonObject, key: string): number {
  const value = parent[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new WeatherProviderError("The weather provider returned an invalid measurement.");
  }
  return value;
}

function stringAt(parent: JsonObject, key: string): string {
  const value = parent[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new WeatherProviderError("The weather provider returned an invalid timestamp.");
  }
  return value;
}

function numbersAt(parent: JsonObject, key: string): number[] {
  const value = parent[key];
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "number" || !Number.isFinite(item))
  ) {
    throw new WeatherProviderError("The weather provider returned an incomplete forecast.");
  }
  return value as number[];
}

function stringsAt(parent: JsonObject, key: string): string[] {
  const value = parent[key];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new WeatherProviderError("The weather provider returned an incomplete forecast.");
  }
  return value as string[];
}

async function fetchJson(url: URL): Promise<JsonObject> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new WeatherProviderError("The weather provider could not be reached.");
  }

  if (!response.ok) {
    throw new WeatherProviderError(
      `The weather provider returned status ${response.status}.`,
    );
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!isObject(payload)) {
    throw new WeatherProviderError("The weather provider returned invalid data.");
  }
  return payload;
}

function source() {
  return {
    ...OPEN_METEO_SOURCE,
    retrievedAt: new Date().toISOString(),
  };
}

function forecastUrl(latitude: number, longitude: number, days: number): URL {
  const url = new URL(FORECAST_URL);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", String(days));
  url.searchParams.set(
    "current",
    [
      "temperature_2m",
      "relative_humidity_2m",
      "apparent_temperature",
      "is_day",
      "precipitation",
      "weather_code",
      "wind_speed_10m",
      "wind_direction_10m",
    ].join(","),
  );
  url.searchParams.set(
    "daily",
    [
      "weather_code",
      "temperature_2m_max",
      "temperature_2m_min",
      "precipitation_probability_max",
      "precipitation_sum",
      "wind_speed_10m_max",
      "sunrise",
      "sunset",
    ].join(","),
  );
  url.searchParams.set(
    "hourly",
    [
      "temperature_2m",
      "precipitation_probability",
      "precipitation",
      "wind_speed_10m",
      "weather_code",
    ].join(","),
  );
  return url;
}

export async function getCurrentWeather(
  latitude: number,
  longitude: number,
  location?: string,
) {
  const payload = await fetchJson(forecastUrl(latitude, longitude, 1));
  const current = objectAt(payload, "current");
  const actualLatitude = typeof payload.latitude === "number" ? payload.latitude : latitude;
  const actualLongitude = typeof payload.longitude === "number" ? payload.longitude : longitude;

  return {
    location: location?.trim() || `${actualLatitude.toFixed(2)}, ${actualLongitude.toFixed(2)}`,
    latitude: actualLatitude,
    longitude: actualLongitude,
    temperatureC: numberAt(current, "temperature_2m"),
    feelsLikeC: numberAt(current, "apparent_temperature"),
    humidityPercent: numberAt(current, "relative_humidity_2m"),
    windSpeedKmh: numberAt(current, "wind_speed_10m"),
    windDirectionDegrees: numberAt(current, "wind_direction_10m"),
    precipitationMm: numberAt(current, "precipitation"),
    weatherCode: numberAt(current, "weather_code"),
    isDay: numberAt(current, "is_day") === 1,
    observedAt: stringAt(current, "time"),
    source: source(),
  };
}

export async function getWeatherForecast(
  latitude: number,
  longitude: number,
  days: number,
) {
  const payload = await fetchJson(forecastUrl(latitude, longitude, days));
  const daily = objectAt(payload, "daily");
  const hourly = objectAt(payload, "hourly");
  const dates = stringsAt(daily, "time");
  const highs = numbersAt(daily, "temperature_2m_max");
  const lows = numbersAt(daily, "temperature_2m_min");
  const rainChances = numbersAt(daily, "precipitation_probability_max");
  const rainfall = numbersAt(daily, "precipitation_sum");
  const winds = numbersAt(daily, "wind_speed_10m_max");
  const codes = numbersAt(daily, "weather_code");
  const sunrises = stringsAt(daily, "sunrise");
  const sunsets = stringsAt(daily, "sunset");
  const dailyCount = Math.min(
    days,
    dates.length,
    highs.length,
    lows.length,
    rainChances.length,
    rainfall.length,
    winds.length,
    codes.length,
  );

  if (dailyCount === 0) {
    throw new WeatherProviderError("No forecast data is available for this location.");
  }

  const daysResult = dates.slice(0, dailyCount).map((date, index) => ({
    date,
    temperatureMaxC: highs[index]!,
    temperatureMinC: lows[index]!,
    precipitationProbabilityPercent: rainChances[index]!,
    precipitationMm: rainfall[index]!,
    windSpeedMaxKmh: winds[index]!,
    weatherCode: codes[index]!,
    sunrise: sunrises[index] ?? null,
    sunset: sunsets[index] ?? null,
  }));

  const hourTimes = stringsAt(hourly, "time");
  const hourTemps = numbersAt(hourly, "temperature_2m");
  const hourRainChance = numbersAt(hourly, "precipitation_probability");
  const hourRain = numbersAt(hourly, "precipitation");
  const hourWinds = numbersAt(hourly, "wind_speed_10m");
  const hourCodes = numbersAt(hourly, "weather_code");
  const currentTime = isObject(payload.current) && typeof payload.current.time === "string"
    ? payload.current.time
    : "";
  const firstHour = Math.max(0, hourTimes.findIndex((time) => time >= currentTime));
  const hours = hourTimes.slice(firstHour, firstHour + 24).map((time, offset) => {
    const index = firstHour + offset;
    return {
      time,
      temperatureC: hourTemps[index]!,
      precipitationProbabilityPercent: hourRainChance[index]!,
      precipitationMm: hourRain[index]!,
      windSpeedKmh: hourWinds[index]!,
      weatherCode: hourCodes[index]!,
    };
  });

  return { days: daysResult, hours, source: source() };
}

export async function searchLocations(query: string) {
  const url = new URL(GEOCODING_URL);
  url.searchParams.set("name", query);
  url.searchParams.set("count", "8");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  const payload = await fetchJson(url);
  const results = Array.isArray(payload.results) ? payload.results : [];

  return results.flatMap((item) => {
    if (!isObject(item)) return [];
    if (
      typeof item.name !== "string" ||
      typeof item.latitude !== "number" ||
      typeof item.longitude !== "number"
    ) {
      return [];
    }
    return [{
      name: item.name,
      admin1: typeof item.admin1 === "string" ? item.admin1 : null,
      country: typeof item.country === "string" ? item.country : null,
      latitude: item.latitude,
      longitude: item.longitude,
      timezone: typeof item.timezone === "string" ? item.timezone : null,
    }];
  });
}

export async function getClimateHistory(
  latitude: number,
  longitude: number,
  startDate: string,
  endDate: string,
) {
  const url = new URL(ARCHIVE_URL);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("start_date", startDate);
  url.searchParams.set("end_date", endDate);
  url.searchParams.set("timezone", "auto");
  url.searchParams.set(
    "daily",
    "temperature_2m_max,temperature_2m_min,precipitation_sum",
  );
  const payload = await fetchJson(url);
  const daily = objectAt(payload, "daily");
  const dates = stringsAt(daily, "time");
  const highs = nullableNumbersAt(daily, "temperature_2m_max", dates.length);
  const lows = nullableNumbersAt(daily, "temperature_2m_min", dates.length);
  const rainfall = nullableNumbersAt(daily, "precipitation_sum", dates.length);

  return {
    days: dates.map((date, index) => ({
      date,
      temperatureMaxC: highs[index] ?? null,
      temperatureMinC: lows[index] ?? null,
      precipitationMm: rainfall[index] ?? null,
    })),
    source: source(),
  };
}

function nullableNumbersAt(
  parent: JsonObject,
  key: string,
  expectedLength: number,
): Array<number | null> {
  const value = parent[key];
  if (
    !Array.isArray(value) ||
    value.length < expectedLength ||
    value.slice(0, expectedLength).some(
      (item) => item !== null && (typeof item !== "number" || !Number.isFinite(item)),
    )
  ) {
    throw new WeatherProviderError("The archive provider returned incomplete climate data.");
  }
  return value.slice(0, expectedLength) as Array<number | null>;
}
