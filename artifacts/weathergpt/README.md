# WeatherGPT

A weather intelligence prototype for Indian cities. The dashboard and chat use retrieved weather data, show source and retrieval time, and disclose when a source cannot be verified.

## Data sources

- **Current conditions, forecasts, and geocoding:** Open-Meteo public endpoints.
- **Historical daily records:** Open-Meteo Archive API.
- **Base map:** OpenStreetMap raster tiles. Weather radar, satellite, and warning-boundary layers are not connected.
- **Official alerts:** Not connected. The app explicitly reports that warning status is unverified and does not invent alerts.
- **Conversational responses:** The shared API server can call OpenAI using the `OPENAI_API_KEY` Replit Secret. If the model is unavailable or rate-limited, chat falls back to a deterministic answer from retrieved weather data. The key configured during this build returned HTTP 429, so generative responses were not confirmed working.

## Run and configure

The WeatherGPT web workflow is served at the project root. It calls the existing shared API server under `/api`.

For local or other deployments, configure `OPENAI_API_KEY` as a server-side secret if AI-generated explanations are wanted. Never put the key in frontend code or commit a real key. Weather retrieval does not require an API key.

```sh
pnpm --filter @workspace/weathergpt run typecheck
pnpm --filter @workspace/api-server run typecheck
```

## Implemented

- Responsive dashboard, seven-day and hourly forecasts, location search, forecast-based crop context, historical weather charts, and assistant conversation.
- English, Hindi, Tamil, Telugu, Malayalam, Kannada, Bengali, and Marathi response-language selection.
- Browser speech recognition for composing a question where supported. Spoken answers are not implemented.
- Local browser storage for preferences, location, and recent chat history.
- Structured request/response validation and source timestamps in the shared API.
- Deterministic routing and fallback answers; the model receives weather data as context and is instructed not to invent observations or official warnings.

## Current limitations

This prototype does not yet include user accounts, server-side chat persistence, subscriptions or push notifications, an authorized IMD warning feed, GFS/WRF model adapters, PostGIS boundaries, radar/satellite map layers, RAG over official bulletins, or speech output. The agricultural page provides weather context and defers crop-specific decisions to local agricultural authorities. These services must be connected and verified before treating the app as a public warning or operational disaster-management system.
