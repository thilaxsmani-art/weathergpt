import { Router, type IRouter } from "express";
import {
  GetActiveAlertsQueryParams,
  GetActiveAlertsResponse,
  GetAgricultureAdvisoryBody,
  GetAgricultureAdvisoryResponse,
  GetClimateHistoryQueryParams,
  GetClimateHistoryResponse,
  GetCurrentWeatherQueryParams,
  GetCurrentWeatherResponse,
  GetDataStatusResponse,
  GetWeatherForecastQueryParams,
  GetWeatherForecastResponse,
  SearchLocationsQueryParams,
  SearchLocationsResponse,
  SendWeatherQuestionBody,
  SendWeatherQuestionResponse,
} from "@workspace/api-zod";
import {
  getClimateHistory,
  getCurrentWeather,
  getWeatherForecast,
  searchLocations,
  WeatherProviderError,
} from "../services/open-meteo";
import {
  getLanguageModelStatus,
  orchestrateWeatherQuestion,
} from "../agents/weather-orchestrator";

const router: IRouter = Router();

function providerError(res: { status: (code: number) => { json: (body: unknown) => unknown } }, error: unknown) {
  const message = error instanceof WeatherProviderError
    ? error.message
    : "The weather provider could not return valid data.";
  res.status(502).json({ error: message });
}

router.get("/weather/current", async (req, res): Promise<void> => {
  const params = GetCurrentWeatherQueryParams.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    const data = await getCurrentWeather(
      params.data.latitude,
      params.data.longitude,
      params.data.location,
    );
    res.json(GetCurrentWeatherResponse.parse(data));
  } catch (error) {
    req.log.warn({ error }, "Current weather lookup failed");
    providerError(res, error);
  }
});

router.get("/weather/forecast", async (req, res): Promise<void> => {
  const params = GetWeatherForecastQueryParams.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    const data = await getWeatherForecast(
      params.data.latitude,
      params.data.longitude,
      params.data.days,
    );
    res.json(GetWeatherForecastResponse.parse(data));
  } catch (error) {
    req.log.warn({ error }, "Weather forecast lookup failed");
    providerError(res, error);
  }
});

router.get("/location/search", async (req, res): Promise<void> => {
  const params = SearchLocationsQueryParams.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    const results = await searchLocations(params.data.query);
    res.json(SearchLocationsResponse.parse(results));
  } catch (error) {
    req.log.warn({ error }, "Location search failed");
    providerError(res, error);
  }
});

router.get("/climate/history", async (req, res): Promise<void> => {
  const params = GetClimateHistoryQueryParams.safeParse({
    ...req.query,
    start_date: validDateParameter(req.query.start_date),
    end_date: validDateParameter(req.query.end_date),
  });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const startDate = params.data.start_date.toISOString().slice(0, 10);
  const endDate = params.data.end_date.toISOString().slice(0, 10);
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  const today = new Date().toISOString().slice(0, 10);
  const maximumRangeMs = 366 * 24 * 60 * 60 * 1000;
  if (end < start || endDate > today || end - start > maximumRangeMs) {
    res.status(400).json({
      error: "Choose a date range within the last 366 days and not in the future.",
    });
    return;
  }

  try {
    const data = await getClimateHistory(
      params.data.latitude,
      params.data.longitude,
      startDate,
      endDate,
    );
    res.json(GetClimateHistoryResponse.parse(data));
  } catch (error) {
    req.log.warn({ error }, "Climate history lookup failed");
    providerError(res, error);
  }
});

router.get("/alerts/active", async (req, res): Promise<void> => {
  const params = GetActiveAlertsQueryParams.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const data = {
    verificationStatus: "unavailable" as const,
    message: "Official warning status cannot be verified. An authorized IMD warning feed is not connected, so no active-alert claims are shown.",
    alerts: [],
    checkedAt: new Date().toISOString(),
    authority: null,
  };
  res.json(GetActiveAlertsResponse.parse(data));
});

router.post("/chat", async (req, res): Promise<void> => {
  const parsed = SendWeatherQuestionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const answer = await orchestrateWeatherQuestion(parsed.data);
  res.json(SendWeatherQuestionResponse.parse(answer));
});

router.post("/advisory/agriculture", async (req, res): Promise<void> => {
  const parsed = GetAgricultureAdvisoryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  try {
    const forecast = await getWeatherForecast(
      parsed.data.latitude,
      parsed.data.longitude,
      7,
    );
    const conditions = forecast.days.slice(0, 3);
    const likelyRainDay = conditions.find(
      (day) => day.precipitationProbabilityPercent >= 50,
    );
    const advisory = likelyRainDay
      ? `For ${parsed.data.crop} near ${parsed.data.location}, the forecast includes a ${Math.round(likelyRainDay.precipitationProbabilityPercent)}% chance of precipitation on ${likelyRainDay.date}. Treat this as weather context only; it is not a crop-specific irrigation or spraying instruction.`
      : `For ${parsed.data.crop} near ${parsed.data.location}, no day in the next three forecast days shows a precipitation probability of 50% or higher. This is weather context only and does not determine irrigation or field operations.`;
    const response = {
      advisory,
      conditions,
      disclaimer: "Forecasts can change. Do not make crop, pesticide, irrigation, or safety decisions from this summary alone; consult your local agricultural extension service and official advisories.",
      source: forecast.source,
    };
    res.json(GetAgricultureAdvisoryResponse.parse(response));
  } catch (error) {
    req.log.warn({ error }, "Agricultural weather advisory failed");
    providerError(res, error);
  }
});

router.get("/system/data-status", (_req, res): void => {
  const modelStatus = getLanguageModelStatus();
  const modelProviderStatus = modelStatus === "available"
    ? "available" as const
    : modelStatus === "unavailable"
      ? "unavailable" as const
      : "limited" as const;
  const data = {
    checkedAt: new Date(),
    providers: [
      {
        name: "Open-Meteo current conditions and forecast",
        status: "limited" as const,
        note: "Public, no-key data source. Availability is checked when a weather request is made.",
      },
      {
        name: "Open-Meteo historical archive",
        status: "limited" as const,
        note: "Historical daily data is available through the archive endpoint when the requested range is supported.",
      },
      {
        name: "India Meteorological Department official warnings",
        status: "unavailable" as const,
        note: "No authorized warning feed is configured; WeatherGPT will not claim to have verified active alerts.",
      },
      {
        name: "OpenAI conversational response",
        status: modelProviderStatus,
        note: modelStatus === "available"
          ? "The most recent model request succeeded."
          : modelStatus === "rate-limited"
            ? "The most recent model request was rate-limited; sourced deterministic answers remain available."
            : modelStatus === "unknown"
              ? "A server-side key is configured; request availability is checked when chat is used."
              : "AI responses are unavailable; sourced deterministic weather responses remain available.",
      },
    ],
  };
  res.json(GetDataStatusResponse.parse(data));
});

function validDateParameter(value: unknown): Date {
  if (typeof value !== "string") return new Date(Number.NaN);
  return new Date(`${value}T00:00:00.000Z`);
}

export default router;
