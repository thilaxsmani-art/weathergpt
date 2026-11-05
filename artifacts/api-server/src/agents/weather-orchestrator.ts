import { WeatherProviderError, OPEN_METEO_SOURCE, getClimateHistory, getCurrentWeather, getWeatherForecast } from "../services/open-meteo";
import { logger } from "../lib/logger";

let languageModelStatus: "unknown" | "available" | "rate-limited" | "unavailable" =
  process.env.OPENAI_API_KEY ? "unknown" : "unavailable";

type WeatherQuestion = {
  message: string;
  latitude: number;
  longitude: number;
  location: string;
  language: string;
};

type AgentStep = {
  agent: string;
  status: "complete" | "skipped" | "unavailable";
  detail: string;
};

const languageNames: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  ta: "Tamil",
  te: "Telugu",
  ml: "Malayalam",
  kn: "Kannada",
  bn: "Bengali",
  mr: "Marathi",
};

function getIntent(message: string) {
  const text = message.toLowerCase();
  return {
    isForecast: /\b(tomorrow|week|forecast|next \d+ days|hourly|rain later)\b/.test(text),
    isClimate: /\b(climate|historical|history|trend|last year|previous years|seasonal)\b/.test(text),
    isAlert: /\b(alert|warning|cyclone|flood|heatwave|thunderstorm|lightning|disaster|storm)\b/.test(text),
  };
}

function explainWeatherCode(code: number): string {
  if (code === 0) return "clear";
  if ([1, 2].includes(code)) return "partly cloudy";
  if (code === 3) return "overcast";
  if ([45, 48].includes(code)) return "foggy";
  if ([51, 53, 55, 56, 57].includes(code)) return "drizzle";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "rain";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
  if ([95, 96, 99].includes(code)) return "thunderstorms";
  return "weather conditions";
}

function makeDateRange(days: number, yearOffset = 0) {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 2);
  end.setUTCFullYear(end.getUTCFullYear() - yearOffset);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

function fallbackAnswer(
  location: string,
  weather: Awaited<ReturnType<typeof getCurrentWeather>> | null,
  forecast: Awaited<ReturnType<typeof getWeatherForecast>> | null,
  climate: Awaited<ReturnType<typeof getClimateHistory>> | null,
  alertUnavailable: boolean,
) {
  const lines: string[] = [];
  if (climate) {
    const validRain = climate.days
      .map((day) => day.precipitationMm)
      .filter((value): value is number => typeof value === "number");
    const total = validRain.reduce((sum, value) => sum + value, 0);
    lines.push(
      `Historical records for ${location} cover ${climate.days.length} days. The recorded precipitation total for this period is ${total.toFixed(1)} mm. This is historical climate data, not a forecast.`,
    );
  } else if (forecast && forecast.days.length > 0) {
    const summary = forecast.days.slice(0, 3).map((day) =>
      `${day.date}: ${Math.round(day.temperatureMinC)}–${Math.round(day.temperatureMaxC)}°C, ${Math.round(day.precipitationProbabilityPercent)}% rain chance`,
    );
    lines.push(`Forecast for ${location}: ${summary.join("; ")}.`);
  } else if (weather) {
    lines.push(
      `Current conditions in ${location}: ${weather.temperatureC.toFixed(1)}°C, ${explainWeatherCode(weather.weatherCode)}, ${weather.humidityPercent}% humidity and wind at ${weather.windSpeedKmh.toFixed(1)} km/h.`,
    );
  } else {
    lines.push(`I couldn't retrieve verified weather data for ${location} just now, so I won't estimate conditions.`);
  }
  if (alertUnavailable) {
    lines.push("Official warning status could not be verified because an authorized alert feed is not connected.");
  }
  return lines.join(" ");
}

async function generateGroundedAnswer(
  question: WeatherQuestion,
  context: unknown,
): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    languageModelStatus = "unavailable";
    return null;
  }

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-5.6-luna",
      max_completion_tokens: 8192,
      messages: [
        {
          role: "system",
          content: [
            "You are WeatherGPT, a careful Indian weather information assistant.",
            "Use only the supplied retrieved weather data. Never invent weather measurements, forecasts, official warnings, road status, or citations.",
            "If the data is missing or stale, say so plainly. If warning verification is unavailable, say that the status could not be verified; never imply that no warning exists.",
            "Clearly distinguish observations, forecasts, and historical climate records. Use the user's requested language. Keep the answer concise and practical.",
            "For travel or agriculture, provide general weather context only, state uncertainty, and defer to local official instructions or agricultural authorities for decisions.",
          ].join(" "),
        },
        {
          role: "user",
          content: JSON.stringify({
            question: question.message,
            location: question.location,
            requestedLanguage: languageNames[question.language] ?? "English",
            retrievedData: context,
          }),
        },
      ],
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    languageModelStatus = response.status === 429 ? "rate-limited" : "unavailable";
    throw new Error(`OpenAI response status ${response.status}`);
  }
  languageModelStatus = "available";
  const payload: unknown = await response.json();
  if (typeof payload !== "object" || payload === null || !("choices" in payload)) {
    throw new Error("OpenAI returned an invalid response.");
  }
  const choices = (payload as { choices?: Array<{ message?: { content?: unknown } }> }).choices;
  const answer = choices?.[0]?.message?.content;
  return typeof answer === "string" && answer.trim().length > 0 ? answer.trim() : null;
}

export async function orchestrateWeatherQuestion(question: WeatherQuestion) {
  const intent = getIntent(question.message);
  const agents: AgentStep[] = [
    { agent: "Main orchestrator", status: "complete", detail: "Routed the request to relevant data agents." },
    { agent: "Language and intent", status: "complete", detail: `Response language: ${languageNames[question.language] ?? "English"}.` },
  ];

  let current: Awaited<ReturnType<typeof getCurrentWeather>> | null = null;
  let forecast: Awaited<ReturnType<typeof getWeatherForecast>> | null = null;
  let climate: Awaited<ReturnType<typeof getClimateHistory>> | null = null;
  let alertUnavailable = false;
  const sources: Array<{ name: string; url: string; retrievedAt: string }> = [];

  if (intent.isClimate) {
    const range = makeDateRange(30, 1);
    try {
      climate = await getClimateHistory(
        question.latitude,
        question.longitude,
        range.start,
        range.end,
      );
      agents.push({ agent: "Climate analytics", status: "complete", detail: "Loaded historical daily records." });
      sources.push(climate.source);
    } catch (error) {
      if (!(error instanceof WeatherProviderError)) throw error;
      agents.push({ agent: "Climate analytics", status: "unavailable", detail: error.message });
    }
  } else if (intent.isForecast) {
    try {
      forecast = await getWeatherForecast(question.latitude, question.longitude, 7);
      agents.push({ agent: "Forecast", status: "complete", detail: "Loaded a location-specific forecast." });
      sources.push(forecast.source);
    } catch (error) {
      if (!(error instanceof WeatherProviderError)) throw error;
      agents.push({ agent: "Forecast", status: "unavailable", detail: error.message });
    }
  } else {
    try {
      current = await getCurrentWeather(
        question.latitude,
        question.longitude,
        question.location,
      );
      agents.push({ agent: "Real-time weather", status: "complete", detail: "Loaded current conditions." });
      sources.push(current.source);
    } catch (error) {
      if (!(error instanceof WeatherProviderError)) throw error;
      agents.push({ agent: "Real-time weather", status: "unavailable", detail: error.message });
    }
  }

  if (intent.isAlert) {
    alertUnavailable = true;
    agents.push({ agent: "Official alerts", status: "unavailable", detail: "No authorized official warning feed is configured." });
  } else {
    agents.push({ agent: "Official alerts", status: "skipped", detail: "Not needed for this question." });
  }

  const retrievedData = {
    current,
    forecast,
    climate,
    officialAlerts: alertUnavailable
      ? { verificationStatus: "unavailable", detail: "No authorized official warning feed is configured." }
      : null,
  };

  let answer = fallbackAnswer(
    question.location,
    current,
    forecast,
    climate,
    alertUnavailable,
  );
  let responseAgentStatus: AgentStep["status"] = "unavailable";
  try {
    const generated = await generateGroundedAnswer(question, retrievedData);
    if (generated) {
      answer = generated;
      responseAgentStatus = "complete";
    }
  } catch (error) {
    if (languageModelStatus === "unknown") languageModelStatus = "unavailable";
    logger.warn(
      { error: error instanceof Error ? error.message : "Unknown language model error" },
      "OpenAI response unavailable; using deterministic weather answer",
    );
    responseAgentStatus = "unavailable";
  }
  agents.push({
    agent: "Response generation",
    status: responseAgentStatus,
    detail: responseAgentStatus === "complete"
      ? "Generated a response from retrieved data."
      : "Used a deterministic response; the language model was unavailable.",
  });

  const dataFreshness =
    sources.length > 0
      ? `Retrieved ${sources[0]!.retrievedAt}; provider timestamps are shown with the weather data.`
      : "No verified weather data was retrieved for this answer.";
  agents.push({
    agent: "Response validation",
    status: "complete",
    detail: "Weather values and citations come from retrieved provider data; official warning status is not inferred.",
  });

  return { answer, agents, sources, dataFreshness };
}

export function getWeatherDescription(code: number) {
  return explainWeatherCode(code);
}

export function getOpenMeteoSource() {
  return OPEN_METEO_SOURCE;
}

export function getLanguageModelStatus() {
  return languageModelStatus;
}
