import { type Dispatch, type FormEvent, type ReactNode, type SetStateAction, useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import {
  Activity, AlertTriangle, ArrowUp, BarChart3, Check, ChevronDown, Cloud,
  CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSun, Compass, Droplets, ExternalLink,
  Globe2, Map, MapPin, Mic, Moon, RefreshCw, Search, Send, Settings2, ShieldCheck, Sprout,
  Sun, Thermometer, Wind, X,
} from 'lucide-react';
import {
  getGetActiveAlertsQueryKey, getGetClimateHistoryQueryKey, getGetCurrentWeatherQueryKey,
  getGetDataStatusQueryKey, getGetWeatherForecastQueryKey, getHealthCheckQueryKey,
  getSearchLocationsQueryKey, useGetActiveAlerts, useGetAgricultureAdvisory,
  useGetClimateHistory, useGetCurrentWeather, useGetDataStatus, useGetWeatherForecast,
  useHealthCheck, useSearchLocations, useSendWeatherQuestion,
} from '@workspace/api-client-react';
import type { AgricultureAnswer, Location } from '@workspace/api-client-react';
import { Link, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';

const queryClient = new QueryClient();
const DEFAULT_LOCATION: Location = {
  name: 'New Delhi', admin1: 'Delhi', country: 'India', latitude: 28.6139, longitude: 77.209,
  timezone: 'Asia/Kolkata',
};
const LANGUAGES = [
  ['en', 'English'], ['hi', 'हिन्दी'], ['ta', 'தமிழ்'], ['te', 'తెలుగు'],
  ['ml', 'മലയാളം'], ['kn', 'ಕನ್ನಡ'], ['bn', 'বাংলা'], ['mr', 'मराठी'],
];
const NAV = [
  { href: '/', label: 'Overview', icon: CloudSun },
  { href: '/chat', label: 'Ask WeatherGPT', icon: Compass },
  { href: '/forecast', label: 'Forecast', icon: BarChart3 },
  { href: '/alerts', label: 'Official alerts', icon: ShieldCheck },
  { href: '/map', label: 'Weather map', icon: Map },
  { href: '/climate', label: 'Climate history', icon: Activity },
  { href: '/agriculture', label: 'Crop advisory', icon: Sprout },
  { href: '/settings', label: 'Settings', icon: Settings2 },
];
type Preferences = { theme: 'light' | 'dark'; language: string; units: 'celsius' | 'fahrenheit'; voice: boolean; location: Location };

function readPreferences(): Preferences {
  try {
    const saved = localStorage.getItem('weathergpt-preferences');
    if (saved) return { ...{ theme: 'light', language: 'en', units: 'celsius', voice: false, location: DEFAULT_LOCATION }, ...JSON.parse(saved) };
  } catch { /* Use the first-run defaults when storage is unavailable. */ }
  return { theme: 'light', language: 'en', units: 'celsius', voice: false, location: DEFAULT_LOCATION };
}
function usePreferences() {
  const [prefs, setPrefs] = useState<Preferences>(readPreferences);
  useEffect(() => {
    localStorage.setItem('weathergpt-preferences', JSON.stringify(prefs));
    document.documentElement.classList.toggle('dark', prefs.theme === 'dark');
  }, [prefs]);
  return [prefs, setPrefs] as const;
}
function temp(value: number | null | undefined, units: Preferences['units']) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${Math.round(units === 'fahrenheit' ? value * 9 / 5 + 32 : value)}°`;
}
function number(value: number | null | undefined, digits = 0) {
  return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
}
function formatTime(value?: string | null) {
  if (!value) return 'Time unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}
function weatherLabel(code?: number) {
  if (code === undefined || code === null) return 'Conditions unavailable';
  if (code === 0) return 'Clear sky';
  if ([1, 2].includes(code)) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if ([45, 48].includes(code)) return 'Fog';
  if ([51, 53, 55, 56, 57].includes(code)) return 'Drizzle';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Rain';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Snow';
  if ([95, 96, 99].includes(code)) return 'Thunderstorm';
  return `Weather code ${code}`;
}
function WeatherIcon({ code, size = 22 }: { code?: number; size?: number }) {
  if (code === undefined || code === null) return <Cloud size={size} />;
  if (code === 0) return <Sun size={size} />;
  if ([1, 2, 3, 45, 48].includes(code)) return code > 40 ? <CloudFog size={size} /> : <CloudSun size={size} />;
  if ([51, 53, 55, 56, 57].includes(code)) return <CloudDrizzle size={size} />;
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return <CloudRain size={size} />;
  if ([95, 96, 99].includes(code)) return <CloudLightning size={size} />;
  return <Cloud size={size} />;
}
function PageHeading({ eyebrow, title, description, trailing }: { eyebrow: string; title: string; description: string; trailing?: ReactNode }) {
  return <div className="page-heading page-enter"><div><div className="eyebrow">{eyebrow}</div><h1 className="page-title">{title}</h1><p className="page-description">{description}</p></div>{trailing}</div>;
}
function LoadingPanel({ label = 'Loading sourced weather data' }: { label?: string }) {
  return <div className="panel panel-pad" aria-label={label}><div className="skeleton" style={{ height: 17, width: 145 }} /><div className="skeleton" style={{ height: 82, marginTop: 22 }} /><div className="skeleton" style={{ height: 13, width: '66%', marginTop: 16 }} /></div>;
}
function QueryError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="error-state" role="alert"><span>{message}</span><button className="button-secondary" onClick={retry} data-testid="button-retry"><RefreshCw size={13} /> Retry</button></div>;
}
function SourceLine({ source }: { source?: { name: string; url: string; retrievedAt: string } }) {
  if (!source) return <div className="source-line"><ShieldCheck size={13} /> Source information unavailable</div>;
  return <div className="source-line"><ShieldCheck size={13} /> Source: <a href={source.url} target="_blank" rel="noreferrer">{source.name}<ExternalLink size={10} style={{ display: 'inline', marginLeft: 4 }} /></a> · Retrieved {formatTime(source.retrievedAt)}</div>;
}

function LocationSearch({ onChoose, placeholder = 'Search a city or place' }: { onChoose: (location: Location) => void; placeholder?: string }) {
  const [term, setTerm] = useState('');
  const params = useMemo(() => ({ query: term.trim() }), [term]);
  const queryKey = getSearchLocationsQueryKey(params);
  const locations = useSearchLocations(params, { query: { enabled: params.query.length >= 2, queryKey } });
  return <div className="search-wrap">
    <div style={{ position: 'relative' }}><Search size={16} style={{ position: 'absolute', left: 13, top: 13, color: 'hsl(var(--muted-foreground))' }} />
      <input className="field" style={{ paddingLeft: 39 }} value={term} onChange={(e) => setTerm(e.target.value)} placeholder={placeholder} aria-label="Search location" data-testid="input-location-search" />
      {term && <button aria-label="Clear search" onClick={() => setTerm('')} className="icon-button" style={{ position: 'absolute', right: 5, top: 5, width: 31, height: 31 }}><X size={14} /></button>}
    </div>
    {term.length >= 2 && <div className="search-results">
      {locations.isLoading ? <div className="search-help" style={{ padding: 13 }}>Searching verified place results…</div>
        : locations.isError ? <div className="search-help" style={{ padding: 13 }}>Location search is unavailable. Try again shortly.</div>
          : locations.data?.length ? locations.data.map((loc, i) => <button className="search-result" key={`${loc.latitude}-${loc.longitude}-${i}`} onClick={() => { onChoose(loc); setTerm(''); }} data-testid={`location-result-${i}`}>
            <MapPin size={15} /> <span><b>{loc.name}</b>{loc.admin1 ? `, ${loc.admin1}` : ''}{loc.country ? `, ${loc.country}` : ''}</span><ChevronDown size={13} style={{ marginLeft: 'auto', transform: 'rotate(-90deg)' }} />
          </button>) : <div className="search-help" style={{ padding: 13 }}>No matching places found.</div>}
    </div>}
  </div>;
}
function AppShell({ children, prefs, setPrefs }: { children: ReactNode; prefs: Preferences; setPrefs: Dispatch<SetStateAction<Preferences>> }) {
  const [path] = useLocation();
  const healthKey = getHealthCheckQueryKey();
  const health = useHealthCheck({ query: { queryKey: healthKey, staleTime: 60_000 } });
  const dataKey = getGetDataStatusQueryKey();
  const providerData = useGetDataStatus({ query: { queryKey: dataKey, staleTime: 60_000 } });
  const active = (href: string) => href === '/' ? path === '/' : path.startsWith(href);
  return <div className="app-shell">
    <aside className="sidebar">
      <Link href="/" className="brand" aria-label="WeatherGPT home"><div className="brand-mark"><CloudSun size={21} /></div><div className="brand-copy"><div className="brand-name">weatherGPT</div><div className="brand-sub">India weather desk</div></div></Link>
      <div className="nav-caption">Your weather desk</div>
      <nav className="nav-list">{NAV.map(({ href, label, icon: Icon }) => <Link href={href} key={href} className={`nav-link ${active(href) ? 'active' : ''}`} data-testid={`nav-${href === '/' ? 'overview' : href.slice(1)}`}><Icon size={17} strokeWidth={1.8} /><span>{label}</span></Link>)}</nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-foot"><div className="data-note"><i className="status-dot" /><span>{health.isLoading || providerData.isLoading ? 'Checking data feeds' : health.isError || providerData.isError ? 'Feed status unavailable' : 'Data feed status checked'}</span></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><MapPin size={16} color="hsl(var(--primary))" /><div><div className="eyebrow">Your location</div><div className="top-location">{prefs.location.name}{prefs.location.admin1 ? `, ${prefs.location.admin1}` : ''}</div></div></div>
        <div className="topbar-actions"><Link href="/settings" className="icon-button" aria-label="Location and settings" data-testid="link-settings"><Settings2 size={17} /></Link><button className="icon-button" aria-label="Toggle theme" onClick={() => setPrefs(p => ({ ...p, theme: p.theme === 'light' ? 'dark' : 'light' }))} data-testid="button-theme"><Moon size={16} /></button></div>
      </header>
      {children}
    </main>
    <nav className="mobile-nav">{NAV.slice(0, 5).map(({ href, label, icon: Icon }) => <Link href={href} key={href} className={`mobile-link ${active(href) ? 'active' : ''}`} data-testid={`mobile-nav-${href === '/' ? 'overview' : href.slice(1)}`}><Icon /><span>{label === 'Ask WeatherGPT' ? 'Ask' : label === 'Official alerts' ? 'Alerts' : label === 'Weather map' ? 'Map' : label}</span></Link>)}</nav>
  </div>;
}

function Dashboard({ prefs, setPrefs }: { prefs: Preferences; setPrefs: Dispatch<SetStateAction<Preferences>> }) {
  const loc = prefs.location;
  const currentParams = useMemo(() => ({ latitude: loc.latitude, longitude: loc.longitude, location: loc.name }), [loc.latitude, loc.longitude, loc.name]);
  const forecastParams = useMemo(() => ({ latitude: loc.latitude, longitude: loc.longitude, days: 7 }), [loc.latitude, loc.longitude]);
  const currentKey = getGetCurrentWeatherQueryKey(currentParams);
  const forecastKey = getGetWeatherForecastQueryKey(forecastParams);
  const current = useGetCurrentWeather(currentParams, { query: { queryKey: currentKey } });
  const forecast = useGetWeatherForecast(forecastParams, { query: { queryKey: forecastKey } });
  const providerStatus = useGetDataStatus({ query: { queryKey: getGetDataStatusQueryKey(), staleTime: 60_000 } });
  const displayTemp = (n: number) => temp(n, prefs.units);
  return <section className="page-content">
    <PageHeading eyebrow="Local conditions · India" title="Weather, made useful." description="Current conditions and what they mean for your day." trailing={<span className="live-chip"><i /> Sourced, not guessed</span>} />
    <div className="grid-main">
      <div>
        {current.isLoading ? <LoadingPanel label="Loading current weather" /> : current.isError ? <QueryError message="Current weather could not be retrieved from its provider." retry={() => current.refetch()} /> : current.data ? <section className="panel weather-hero" data-testid="current-weather">
          <div className="hero-kicker"><MapPin size={13} /> {current.data.location} <span>·</span> Updated {formatTime(current.data.observedAt)}</div>
          <div className="hero-weather-row"><div><div className="temperature">{displayTemp(current.data.temperatureC).replace('°', '')}<sup>°{prefs.units === 'celsius' ? 'C' : 'F'}</sup></div><div className="weather-condition">{weatherLabel(current.data.weatherCode)}</div></div><div className="weather-symbol"><WeatherIcon code={current.data.weatherCode} size={64} /></div><div className="hero-side"><div className="feels">Feels like<strong>{displayTemp(current.data.feelsLikeC)}</strong></div></div></div>
          <div className="hero-meta"><span>Humidity<b>{number(current.data.humidityPercent)}%</b></span><span>Wind<b>{number(current.data.windSpeedKmh)} km/h</b></span><span>Rain<b>{number(current.data.precipitationMm, 1)} mm</b></span></div>
          <SourceLine source={current.data.source} />
        </section> : <div className="empty-state">Current conditions are not available from the selected provider.</div>}
        <div className="stat-grid">
          <div className="stat-tile"><div className="stat-label"><Thermometer size={14} /> Feels like</div><div className="stat-value">{current.data ? displayTemp(current.data.feelsLikeC) : '—'}<span className="stat-unit">now</span></div></div>
          <div className="stat-tile"><div className="stat-label"><Droplets size={14} /> Humidity</div><div className="stat-value">{current.data ? number(current.data.humidityPercent) : '—'}<span className="stat-unit">%</span></div></div>
          <div className="stat-tile"><div className="stat-label"><Wind size={14} /> Wind</div><div className="stat-value">{current.data ? number(current.data.windSpeedKmh) : '—'}<span className="stat-unit">km/h</span></div></div>
        </div>
      </div>
      <aside className="panel panel-pad">
        <h2 className="section-title">Your place <MapPin size={16} color="hsl(var(--primary))" /></h2>
        <LocationSearch onChoose={location => setPrefs(p => ({ ...p, location }))} />
        <p className="search-help">Choose a place to refresh every weather view. Saved on this device.</p>
        <div style={{ borderTop: '1px solid hsl(var(--border))', margin: '20px 0 16px' }} />
        <div className="section-title">Provider status <small>source status</small></div>
        {providerStatus.isLoading ? <div className="skeleton" style={{ height: 70 }} /> :
          providerStatus.data?.providers?.length ? providerStatus.data.providers.map(p => <div className="provider-row" key={p.name}><div><b>{p.name}</b><div className="search-help">{p.note}</div></div><span className={`provider-badge ${p.status}`}>{p.status}</span></div>) :
            <div className="search-help">Provider details are currently unavailable.</div>}
        <div className="source-line"><Activity size={13} /> Status checked {providerStatus.data?.checkedAt ? formatTime(providerStatus.data.checkedAt) : providerStatus.isError ? 'unavailable' : 'feed status'}</div>
      </aside>
    </div>
    <div className="two-col">
      <section className="panel panel-pad"><h2 className="section-title">Next seven days <Link href="/forecast" className="eyebrow" style={{ color: 'hsl(var(--primary))' }}>Full forecast →</Link></h2>
        {forecast.isLoading ? <div className="skeleton" style={{ height: 125 }} /> : forecast.isError ? <QueryError message="Forecast data is unavailable right now." retry={() => forecast.refetch()} /> : forecast.data?.days?.length ? <div className="forecast-strip">{forecast.data.days.map((day, i) => <div className="forecast-day" key={day.date}><div className="forecast-day-label">{i === 0 ? 'Today' : new Date(day.date).toLocaleDateString(undefined, { weekday: 'short' })}</div><div className="forecast-icon"><WeatherIcon code={day.weatherCode} size={22} /></div><div className="forecast-range">{displayTemp(day.temperatureMaxC)} <span style={{ color: 'hsl(var(--muted-foreground))' }}>{displayTemp(day.temperatureMinC)}</span></div><div className="forecast-rain"><Droplets size={10} style={{ display: 'inline' }} /> {number(day.precipitationProbabilityPercent)}%</div></div>)}</div> : <div className="empty-state">No forecast days were returned.</div>}
        <SourceLine source={forecast.data?.source} />
      </section>
      <section className="panel panel-pad"><h2 className="section-title">Ask about your day <Compass size={17} color="hsl(var(--accent))" /></h2><p className="page-description" style={{ margin: '-8px 0 17px' }}>Get an answer grounded in the latest available local data.</p>
        <Link href="/chat" className="button-primary" style={{ width: '100%' }}>Open weather assistant <ArrowUp size={14} /></Link>
        <div className="source-line"><ShieldCheck size={13} /> Every answer shows its sources and freshness</div>
      </section>
    </div>
  </section>;
}

function ForecastPage({ prefs }: { prefs: Preferences }) {
  const loc = prefs.location;
  const params = useMemo(() => ({ latitude: loc.latitude, longitude: loc.longitude, days: 7 }), [loc.latitude, loc.longitude]);
  const key = getGetWeatherForecastQueryKey(params);
  const forecast = useGetWeatherForecast(params, { query: { queryKey: key } });
  const [tab, setTab] = useState<'days' | 'hours'>('days');
  return <section className="page-content"><PageHeading eyebrow="Plan ahead" title="Forecast" description={`Hourly detail and a seven-day outlook for ${loc.name}.`} trailing={<span className="live-chip"><i /> Provider sourced</span>} />
    <div className="pill-tabs" role="tablist"><button className={`pill-tab ${tab === 'days' ? 'selected' : ''}`} onClick={() => setTab('days')} data-testid="tab-7day">7 days</button><button className={`pill-tab ${tab === 'hours' ? 'selected' : ''}`} onClick={() => setTab('hours')} data-testid="tab-hourly">Hourly</button></div>
    <section className="panel panel-pad" style={{ marginTop: 15 }}>
      {forecast.isLoading ? <LoadingPanel /> : forecast.isError ? <QueryError message="Forecast data could not be loaded." retry={() => forecast.refetch()} /> : tab === 'days' ? forecast.data?.days?.length ? <>
        <div className="day-row day-row-head"><span>Day</span><span>Sky</span><span>High / low</span><span>Rain chance</span><span>Wind</span></div>
        {forecast.data.days.map((d, i) => <div className="day-row" key={d.date} data-testid={`forecast-day-${i}`}><b>{i === 0 ? 'Today' : new Date(d.date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</b><span style={{ color: 'hsl(var(--accent))' }}><WeatherIcon code={d.weatherCode} size={19} /></span><span className="day-temp">{temp(d.temperatureMaxC, prefs.units)} / {temp(d.temperatureMinC, prefs.units)}</span><span><div className="rain-track"><span style={{ width: `${Math.min(100, Math.max(0, d.precipitationProbabilityPercent))}%` }} /></div><small className="search-help">{number(d.precipitationProbabilityPercent)}% · {number(d.precipitationMm, 1)} mm</small></span><span className="day-temp">{number(d.windSpeedMaxKmh)} km/h</span></div>)}
        <SourceLine source={forecast.data.source} />
      </> : <div className="empty-state">No daily forecast was returned.</div> : forecast.data?.hours?.length ? <div style={{ overflowX: 'auto' }}><div className="forecast-strip" style={{ gridTemplateColumns: 'repeat(12, 78px)' }}>{forecast.data.hours.map((h, i) => <div className="forecast-day" key={h.time}><div className="forecast-day-label">{new Date(h.time).toLocaleTimeString(undefined, { hour: 'numeric' })}</div><div className="forecast-icon"><WeatherIcon code={h.weatherCode} size={22} /></div><div className="forecast-range">{temp(h.temperatureC, prefs.units)}</div><div className="forecast-rain">{number(h.precipitationProbabilityPercent)}% rain</div><div className="search-help">{number(h.windSpeedKmh)} km/h</div></div>)}</div><SourceLine source={forecast.data.source} /></div> : <div className="empty-state">Hourly forecast data is unavailable.</div>}
    </section>
  </section>;
}

function AlertsPage({ location }: { location: Location }) {
  const params = useMemo(() => ({ location: location.name }), [location.name]);
  const key = getGetActiveAlertsQueryKey(params);
  const status = useGetActiveAlerts(params, { query: { queryKey: key, refetchInterval: 300_000 } });
  return <section className="page-content"><PageHeading eyebrow="Official warning feed" title="Alerts & warnings" description={`Verification status for ${location.name}. Only official alerts are shown.`} trailing={<span className="live-chip"><ShieldCheck size={12} /> Verification first</span>} />
    {status.isLoading ? <LoadingPanel label="Checking official alert source" /> : status.isError ? <QueryError message="Official alert verification could not be completed. This does not confirm that there are no alerts." retry={() => status.refetch()} /> : status.data ? <>
      <div className={`alert-banner ${status.data.verificationStatus === 'unavailable' ? 'unavailable' : ''}`} data-testid="alert-verification">
        {status.data.verificationStatus === 'verified' ? <ShieldCheck size={20} color="hsl(var(--primary))" /> : <AlertTriangle size={20} color="hsl(var(--accent))" />}
        <div><div className="alert-title">{status.data.verificationStatus === 'verified' ? 'Official feed checked' : 'Official feed unavailable'}</div><div className="alert-copy">{status.data.message}</div><div className="source-line" style={{ marginTop: 8 }}>Checked {formatTime(status.data.checkedAt)}{status.data.authority ? ` · ${status.data.authority}` : ''}</div></div>
      </div>
      <section className="panel panel-pad" style={{ marginTop: 18 }}><h2 className="section-title">Verified alerts <small>{status.data.alerts?.length ?? 0} reported</small></h2>
        {status.data.alerts?.length ? status.data.alerts.map(alert => <article key={alert.id} style={{ borderTop: '1px solid hsl(var(--border))', padding: '17px 0' }}>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}><div><div className="eyebrow">{alert.category} · {alert.officialSeverity}</div><h3 style={{ margin: '7px 0', font: '700 16px var(--app-font-display)' }}>{alert.affectedArea}</h3></div><span className="provider-badge limited">{alert.officialSeverity}</span></div>
          <div className="search-help">{alert.authority} · Issued {formatTime(alert.issuedAt)}{alert.validUntil ? ` · Until ${formatTime(alert.validUntil)}` : ''}</div>
          {alert.instructions && <p className="page-description" style={{ lineHeight: 1.6 }}>{alert.instructions}</p>}
          <a className="source-line" href={alert.sourceUrl} target="_blank" rel="noreferrer">Open official notice <ExternalLink size={12} /></a>
        </article>) : status.data.verificationStatus === 'verified' ? <div className="empty-state"><ShieldCheck size={20} /><strong>No active alerts reported</strong>The official feed was checked. This is a verified result at the time shown above.</div> : <div className="empty-state"><AlertTriangle size={20} /><strong>Alert status is unknown</strong>We cannot confirm whether warnings are active until the official feed is available.</div>}
      </section>
    </> : <div className="empty-state">Alert status is unavailable.</div>}
  </section>;
}

function MapPage({ prefs }: { prefs: Preferences }) {
  const loc = prefs.location;
  const params = useMemo(() => ({ latitude: loc.latitude, longitude: loc.longitude, days: 1 }), [loc.latitude, loc.longitude]);
  const key = getGetWeatherForecastQueryKey(params);
  const forecast = useGetWeatherForecast(params, { query: { queryKey: key } });
  const [zoom, setZoom] = useState(11);
  const map = useMemo(() => {
    const safeLatitude = Math.max(-85.0511, Math.min(85.0511, loc.latitude));
    const worldSize = 2 ** zoom;
    const x = ((loc.longitude + 180) / 360) * worldSize;
    const latitudeRadians = (safeLatitude * Math.PI) / 180;
    const y = ((1 - Math.asinh(Math.tan(latitudeRadians)) / Math.PI) / 2) * worldSize;
    const centerX = Math.floor(x);
    const centerY = Math.floor(y);
    const tiles = [];
    for (let row = -1; row <= 1; row++) {
      for (let column = -1; column <= 1; column++) {
        const tileX = ((centerX + column) % worldSize + worldSize) % worldSize;
        const tileY = centerY + row;
        tiles.push({
          x: tileX,
          y: tileY,
          left: (column + 1) * 256,
          top: (row + 1) * 256,
          valid: tileY >= 0 && tileY < worldSize,
        });
      }
    }
    return {
      tiles,
      markerX: (x - centerX + 1) * 256,
      markerY: (y - centerY + 1) * 256,
    };
  }, [loc.latitude, loc.longitude, zoom]);
  return <section className="page-content"><PageHeading eyebrow="Location context" title="Weather map" description="A live base map for your selected location, with only verified weather context shown alongside it." />
    <div className="grid-main" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(270px,.8fr)' }}>
      <div className="map-canvas" aria-label={`Map centered on ${loc.name}`}>
        <div className="raster-map" role="img" aria-label={`OpenStreetMap tiles around ${loc.name}`}>
          {map.tiles.filter(tile => tile.valid).map(tile => <img className="raster-tile" key={`${zoom}-${tile.x}-${tile.y}`} src={`https://tile.openstreetmap.org/${zoom}/${tile.x}/${tile.y}.png`} alt="" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" style={{ left: tile.left, top: tile.top }} />)}
          <div className="map-pin" aria-hidden="true" style={{ left: map.markerX - 9, top: map.markerY - 18 }} />
        </div>
        <div className="map-controls" aria-label="Map zoom controls"><button className="icon-button" onClick={() => setZoom(value => Math.min(15, value + 1))} aria-label="Zoom in" disabled={zoom >= 15}>+</button><button className="icon-button" onClick={() => setZoom(value => Math.max(5, value - 1))} aria-label="Zoom out" disabled={zoom <= 5}>−</button></div>
        <div className="map-overlay"><div className="map-legend"><b>OpenStreetMap</b><div className="search-help">Base map only · no verified weather overlays</div></div><div className="map-scale"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a><div>{loc.latitude.toFixed(3)}° · {loc.longitude.toFixed(3)}°</div></div></div>
      </div>
      <aside className="panel panel-pad"><h2 className="section-title">Local forecast</h2>{forecast.isLoading ? <div className="skeleton" style={{ height: 105 }} /> : forecast.isError ? <QueryError message="Forecast context unavailable." retry={() => forecast.refetch()} /> : forecast.data?.days?.length ? <><div style={{ display: 'flex', alignItems: 'center', gap: 13, padding: '8px 0 18px' }}><span style={{ color: 'hsl(var(--accent))' }}><WeatherIcon code={forecast.data.days[0].weatherCode} size={35} /></span><div><div style={{ font: '600 24px var(--app-font-display)' }}>{temp(forecast.data.days[0].temperatureMaxC, prefs.units)} <span style={{ color: 'hsl(var(--muted-foreground))' }}>{temp(forecast.data.days[0].temperatureMinC, prefs.units)}</span></div><div className="search-help">{weatherLabel(forecast.data.days[0].weatherCode)}</div></div></div><div className="provider-row"><span>Rain probability</span><b>{number(forecast.data.days[0].precipitationProbabilityPercent)}%</b></div><div className="provider-row"><span>Expected precipitation</span><b>{number(forecast.data.days[0].precipitationMm, 1)} mm</b></div><SourceLine source={forecast.data.source} /></> : <div className="empty-state">No forecast layer data returned.</div>}<p className="search-help" style={{ lineHeight: 1.55 }}>This view does not draw radar, satellite, or warning boundaries when no verified map layer is available.</p></aside>
    </div>
  </section>;
}

function ClimatePage({ prefs }: { prefs: Preferences }) {
  const loc = prefs.location;
  const [period, setPeriod] = useState(30);
  const dates = useMemo(() => { const end = new Date(); end.setUTCDate(end.getUTCDate() - 5); const start = new Date(end); start.setUTCDate(start.getUTCDate() - period + 1); return { start_date: start.toISOString().slice(0, 10), end_date: end.toISOString().slice(0, 10) }; }, [period]);
  const params = useMemo(() => ({ latitude: loc.latitude, longitude: loc.longitude, ...dates }), [loc.latitude, loc.longitude, dates]);
  const key = getGetClimateHistoryQueryKey(params);
  const climate = useGetClimateHistory(params, { query: { queryKey: key } });
  const days = climate.data?.days ?? [];
  const validHighs = days.map(d => d.temperatureMaxC).filter((n): n is number => n !== null && n !== undefined);
  const validRains = days.map(d => d.precipitationMm).filter((n): n is number => n !== null && n !== undefined);
  const avgHigh = validHighs.length ? validHighs.reduce((a, b) => a + b, 0) / validHighs.length : null;
  const rainTotal = validRains.length ? validRains.reduce((a, b) => a + b, 0) : null;
  return <section className="page-content"><PageHeading eyebrow="Observed history" title="Climate history" description={`Explore the historical records returned for ${loc.name}. Missing days remain missing.`} trailing={<div className="pill-tabs"><button className={`pill-tab ${period === 30 ? 'selected' : ''}`} onClick={() => setPeriod(30)} data-testid="period-30">30 days</button><button className={`pill-tab ${period === 90 ? 'selected' : ''}`} onClick={() => setPeriod(90)} data-testid="period-90">90 days</button></div>} />
    {climate.isLoading ? <LoadingPanel /> : climate.isError ? <QueryError message="Historical climate records are unavailable." retry={() => climate.refetch()} /> : climate.data ? <>
      <div className="stat-grid" style={{ marginTop: 0, marginBottom: 18 }}><div className="stat-tile"><div className="stat-label"><Thermometer size={14} /> Mean recorded high</div><div className="stat-value">{avgHigh === null ? '—' : temp(avgHigh, prefs.units)}</div></div><div className="stat-tile"><div className="stat-label"><Droplets size={14} /> Recorded rainfall</div><div className="stat-value">{rainTotal === null ? '—' : number(rainTotal, 1)}<span className="stat-unit">mm</span></div></div><div className="stat-tile"><div className="stat-label"><Activity size={14} /> Days with records</div><div className="stat-value">{days.length}<span className="stat-unit">returned</span></div></div></div>
      <div className="grid-main" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(250px,.7fr)' }}><section className="panel panel-pad"><h2 className="section-title">Daily temperature range <small>Provider records only</small></h2>{days.length ? <ClimateChart days={days} units={prefs.units} /> : <div className="empty-state">No climate records were returned for this period.</div>}<SourceLine source={climate.data.source} /></section><section className="panel panel-pad"><h2 className="section-title">Daily observations <small>{days.length} records</small></h2><div style={{ maxHeight: 340, overflowY: 'auto' }}>{days.length ? days.map((d, i) => <div className="provider-row" key={`${d.date}-${i}`}><span>{new Date(d.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span><b>{temp(d.temperatureMaxC, prefs.units)} / {temp(d.temperatureMinC, prefs.units)} · {d.precipitationMm == null ? '—' : `${number(d.precipitationMm, 1)} mm`}</b></div>) : <div className="search-help">No daily rows to display.</div>}</div></section></div>
    </> : <div className="empty-state">Climate history is unavailable.</div>}
  </section>;
}
function ClimateChart({ days, units }: { days: { date: string; temperatureMaxC: number | null; temperatureMinC: number | null; precipitationMm: number | null }[]; units: Preferences['units'] }) {
  const valid = days.filter(d => d.temperatureMaxC != null && d.temperatureMinC != null);
  if (!valid.length) return <div className="empty-state">Temperature values were not provided for these dates.</div>;
  const min = Math.min(...valid.map(d => d.temperatureMinC!)) - 2;
  const max = Math.max(...valid.map(d => d.temperatureMaxC!)) + 2;
  const width = 700; const height = 225; const x = (i: number) => 18 + (i / Math.max(1, valid.length - 1)) * (width - 36); const y = (n: number) => 16 + ((max - n) / (max - min || 1)) * (height - 42);
  const line = (field: 'temperatureMaxC' | 'temperatureMinC') => valid.map((d, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(d[field]!)}`).join(' ');
  return <div style={{ overflowX: 'auto' }}><svg className="mini-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Historical daily high and low temperatures" style={{ minWidth: 400, height: 225 }}>
    {[0, .5, 1].map((v, i) => <g key={i}><line x1="18" x2={width - 18} y1={16 + v * (height - 42)} y2={16 + v * (height - 42)} stroke="hsl(var(--border))" strokeDasharray="3 5" /><text x="18" y={12 + v * (height - 42)} fill="hsl(var(--muted-foreground))" fontSize="10">{temp(max - v * (max - min), units)}</text></g>)}
    <path d={line('temperatureMaxC')} fill="none" stroke="hsl(var(--accent))" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /><path d={line('temperatureMinC')} fill="none" stroke="hsl(var(--primary))" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    {valid.map((d, i) => <g key={d.date}><circle cx={x(i)} cy={y(d.temperatureMaxC!)} r="3" fill="hsl(var(--accent))" /><circle cx={x(i)} cy={y(d.temperatureMinC!)} r="3" fill="hsl(var(--primary))" /></g>)}
    <text x="20" y={height - 4} fill="hsl(var(--muted-foreground))" fontSize="10">{valid[0].date}</text><text x={width - 85} y={height - 4} fill="hsl(var(--muted-foreground))" fontSize="10">{valid[valid.length - 1].date}</text>
  </svg><div className="chat-meta"><span><i style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 99, background: 'hsl(var(--accent))' }} /> High</span><span><i style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 99, background: 'hsl(var(--primary))' }} /> Low</span></div></div>;
}

type ChatItem = { role: 'user' | 'assistant'; text: string; answer?: { agents: { agent: string; status: string; detail: string }[]; sources: { name: string; url: string }[]; dataFreshness: string } };
function readChatHistory(): ChatItem[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem('weathergpt-chat-history') || '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter((item): item is ChatItem =>
      typeof item === 'object' && item !== null &&
      ((item as ChatItem).role === 'user' || (item as ChatItem).role === 'assistant') &&
      typeof (item as ChatItem).text === 'string',
    ).slice(-60);
  } catch {
    return [];
  }
}
function ChatPage({ prefs }: { prefs: Preferences }) {
  const [message, setMessage] = useState('');
  const [thread, setThread] = useState<ChatItem[]>(readChatHistory);
  const ask = useSendWeatherQuestion();
  const [voiceMessage, setVoiceMessage] = useState('');
  useEffect(() => {
    localStorage.setItem('weathergpt-chat-history', JSON.stringify(thread.slice(-60)));
  }, [thread]);
  const submit = (e: FormEvent) => {
    e.preventDefault(); const prompt = message.trim(); if (!prompt || ask.isPending) return;
    setThread(old => [...old, { role: 'user', text: prompt }]); setMessage('');
    ask.mutate({ data: { message: prompt, latitude: prefs.location.latitude, longitude: prefs.location.longitude, location: prefs.location.name, language: prefs.language } }, {
      onSuccess: answer => setThread(old => [...old, { role: 'assistant', text: answer.answer, answer }]),
      onError: () => setThread(old => [...old, { role: 'assistant', text: 'I could not retrieve a grounded answer just now. Please try again when the weather sources are available.' }]),
    });
  };
  const startSpeech = () => {
    if (!prefs.voice) { setVoiceMessage('Enable speech input in Settings first.'); return; }
    type SpeechRecognitionLike = { lang: string; interimResults: boolean; onresult: (event: { results: { [index: number]: { [index: number]: { transcript: string } } } }) => void; onerror: () => void; start: () => void };
    const w = window as Window & { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
    const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Speech) { setVoiceMessage('Speech input is not supported in this browser.'); return; }
    const recognition = new Speech(); recognition.lang = prefs.language === 'en' ? 'en-IN' : prefs.language; recognition.interimResults = false;
    recognition.onresult = event => { const spoken = event.results[0]?.[0]?.transcript; if (spoken) setMessage(current => `${current}${current ? ' ' : ''}${spoken}`); setVoiceMessage('Speech added to your question.'); };
    recognition.onerror = () => setVoiceMessage('Microphone input could not be captured.');
    setVoiceMessage('Listening…'); recognition.start();
  };
  return <section className="page-content"><div className="chat-layout"><div className="chat-intro"><div className="eyebrow">Weather-grounded assistant</div><h1>Ask what the sky means<br />for your plans.</h1><p>Answers use available weather data and cite what they rely on. If a source is unavailable, we’ll say so.</p></div>
    <div className="chat-thread">{thread.length === 0 && <div className="empty-state" style={{ background: 'hsl(var(--card) / .65)' }}><Compass size={21} /><strong>Start with a local question</strong>Try “Should I carry an umbrella this evening?” or “Is it too windy to spray my field?”</div>}
      {thread.map((item, i) => <div key={`${i}-${item.role}`}><div className={`chat-bubble ${item.role}`} data-testid={`chat-message-${i}`}>{item.text}</div>{item.answer && <div style={{ marginTop: 9, marginLeft: 3 }}><div className="chat-meta">Data freshness: {item.answer.dataFreshness}{item.answer.agents.map((a, ix) => <span key={`${a.agent}-${ix}`}>{a.agent} · {a.status}</span>)}</div>{item.answer.sources.length > 0 && <div className="chat-meta">{item.answer.sources.map((s, ix) => <a href={s.url} target="_blank" rel="noreferrer" key={`${s.url}-${ix}`}>{s.name} <ExternalLink size={10} /></a>)}</div>}</div>}</div>)}
      {ask.isPending && <div className="chat-bubble"><div className="skeleton" style={{ height: 13, width: 180 }} /><div className="skeleton" style={{ height: 13, width: 240, marginTop: 9 }} /></div>}
    </div>
    <form className="chat-compose" onSubmit={submit}><textarea value={message} onChange={e => setMessage(e.target.value)} placeholder={`Ask about ${prefs.location.name}…`} maxLength={2000} aria-label="Ask WeatherGPT" data-testid="input-weather-question" />
      <button type="button" className="icon-button" aria-label="Speak your question" onClick={startSpeech} data-testid="button-speech" title={prefs.voice ? 'Speech to text' : 'Enable speech input in Settings'}><Mic size={17} /></button><button className="button-primary" type="submit" disabled={!message.trim() || ask.isPending} data-testid="button-send-question"><Send size={15} /> Ask</button></form>
    {voiceMessage && <div className="search-help" role="status">{voiceMessage}</div>}
    {ask.isError && <div className="error-state" style={{ marginTop: 12 }}>The weather assistant is temporarily unavailable. Your question is still here to retry.</div>}
    <div className="chat-meta"><span><ShieldCheck size={12} /> No unsupported claims</span><span><Globe2 size={12} /> Response language: {LANGUAGES.find(x => x[0] === prefs.language)?.[1]}</span></div>
  </div></section>;
}

function AgriculturePage({ prefs }: { prefs: Preferences }) {
  const [crop, setCrop] = useState('');
  const [result, setResult] = useState<AgricultureAnswer | null>(null);
  const advisory = useGetAgricultureAdvisory();
  const submit = (e: FormEvent) => { e.preventDefault(); if (!crop.trim()) return; setResult(null); advisory.mutate({ data: { crop: crop.trim(), latitude: prefs.location.latitude, longitude: prefs.location.longitude, location: prefs.location.name, language: prefs.language } }, { onSuccess: setResult }); };
  return <section className="page-content"><PageHeading eyebrow="For growing decisions" title="Crop advisory" description={`Forecast-based guidance for ${prefs.location.name}. Advisory is not a substitute for local agronomist advice.`} trailing={<span className="live-chip"><Sprout size={12} /> Conditions-led</span>} />
    <div className="grid-main" style={{ gridTemplateColumns: 'minmax(0,1.15fr) minmax(270px,.75fr)' }}><section className="panel panel-pad"><h2 className="section-title">What are you growing?</h2><form className="crop-form" onSubmit={submit}><div><label className="field-label" htmlFor="crop-input">Crop or variety</label><input id="crop-input" className="field" value={crop} onChange={e => setCrop(e.target.value)} placeholder="e.g. paddy, cotton, tomato" maxLength={80} data-testid="input-crop" /></div><button className="button-primary" type="submit" disabled={!crop.trim() || advisory.isPending} data-testid="button-get-advisory">{advisory.isPending ? 'Checking…' : 'Get advisory'} <ArrowUp size={14} /></button></form>
      {advisory.isPending && <div style={{ marginTop: 18 }}><div className="skeleton" style={{ height: 15, width: '40%' }} /><div className="skeleton" style={{ height: 86, marginTop: 12 }} /></div>}
      {advisory.isError && <div className="error-state" style={{ marginTop: 17 }}>Crop guidance could not be retrieved. No recommendation has been inferred.</div>}
      {result && <div className="advisory-result" data-testid="advisory-result">{result.advisory}<div className="advisory-disclaimer">{result.disclaimer}</div><SourceLine source={result.source} /></div>}
    </section><aside className="panel panel-pad"><h2 className="section-title">Available conditions <CloudSun size={17} color="hsl(var(--primary))" /></h2><p className="page-description" style={{ margin: '-7px 0 14px' }}>Any advice returned is grounded in this location’s forecast data.</p>{result?.conditions?.length ? result.conditions.slice(0, 3).map((d, i) => <div className="provider-row" key={`${d.date}-${i}`}><span>{new Date(d.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span><b>{temp(d.temperatureMaxC, prefs.units)} / {temp(d.temperatureMinC, prefs.units)} · {number(d.precipitationProbabilityPercent)}% rain</b></div>) : <div className="empty-state"><Sprout size={19} /><strong>No advisory conditions yet</strong>Submit a crop to request a forecast-linked advisory. Conditions will not be estimated.</div>}</aside></div>
  </section>;
}

function SettingsPage({ prefs, setPrefs }: { prefs: Preferences; setPrefs: React.Dispatch<React.SetStateAction<Preferences>> }) {
  const [saved, setSaved] = useState(false);
  const update = (values: Partial<Preferences>) => { setPrefs(p => ({ ...p, ...values })); setSaved(true); window.setTimeout(() => setSaved(false), 1800); };
  return <section className="page-content"><PageHeading eyebrow="Personalize your desk" title="Settings" description="Preferences are stored on this device and apply across your weather views." trailing={saved ? <span className="live-chip"><Check size={12} /> Saved locally</span> : undefined} />
    <div className="grid-main" style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(250px,.75fr)' }}><section className="panel panel-pad"><h2 className="section-title">Display & language</h2>
      <div className="settings-row"><div><div className="settings-label">Language</div><div className="settings-help">Assistant replies use this language.</div></div><div className="settings-control"><select className="select-field" value={prefs.language} onChange={e => update({ language: e.target.value })} aria-label="Language" data-testid="select-language">{LANGUAGES.map(([code, label]) => <option value={code} key={code}>{label}</option>)}</select></div></div>
      <div className="settings-row"><div><div className="settings-label">Temperature units</div><div className="settings-help">Forecast data is converted for display.</div></div><div className="settings-control"><select className="select-field" value={prefs.units} onChange={e => update({ units: e.target.value as Preferences['units'] })} aria-label="Temperature units" data-testid="select-units"><option value="celsius">Celsius (°C)</option><option value="fahrenheit">Fahrenheit (°F)</option></select></div></div>
      <div className="settings-row"><div><div className="settings-label">Appearance</div><div className="settings-help">Choose a light or low-glare palette.</div></div><div className="settings-control"><select className="select-field" value={prefs.theme} onChange={e => update({ theme: e.target.value as Preferences['theme'] })} aria-label="Theme" data-testid="select-theme"><option value="light">Daylight</option><option value="dark">Night watch</option></select></div></div>
      <div className="settings-row"><div><div className="settings-label">Speech input</div><div className="settings-help">Uses your browser’s speech recognition to fill the question field. No spoken answers.</div></div><div className="settings-control"><button className={`button-secondary ${prefs.voice ? 'selected' : ''}`} onClick={() => update({ voice: !prefs.voice })} data-testid="button-voice-setting">{prefs.voice ? 'Enabled' : 'Disabled'}</button></div></div>
    </section><aside className="panel panel-pad"><h2 className="section-title">Saved location <MapPin size={16} color="hsl(var(--primary))" /></h2><div style={{ padding: '12px 0 17px' }}><div className="eyebrow">Current selection</div><div style={{ font: '700 19px var(--app-font-display)', marginTop: 6 }}>{prefs.location.name}</div><div className="search-help">{prefs.location.admin1 ? `${prefs.location.admin1} · ` : ''}{prefs.location.country || 'Location selected'}</div></div><LocationSearch onChoose={location => update({ location })} placeholder="Find another location" /><div className="source-line"><MapPin size={12} /> {prefs.location.latitude.toFixed(4)}, {prefs.location.longitude.toFixed(4)}</div><div className="alert-banner" style={{ marginTop: 20 }}><ShieldCheck size={17} color="hsl(var(--primary))" /><div><div className="alert-title">Saved on this device</div><div className="alert-copy">Your location and preferences stay in this browser. No weather values are stored here.</div></div></div></aside></div>
  </section>;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}
function RoutedApp({ prefs, setPrefs }: { prefs: Preferences; setPrefs: Dispatch<SetStateAction<Preferences>> }) {
  return <RoutedErrorBoundary><AppShell prefs={prefs} setPrefs={setPrefs}><Switch>
    <Route path="/" component={() => <Dashboard prefs={prefs} setPrefs={setPrefs} />} />
    <Route path="/chat" component={() => <ChatPage prefs={prefs} />} />
    <Route path="/forecast" component={() => <ForecastPage prefs={prefs} />} />
    <Route path="/alerts" component={() => <AlertsPage location={prefs.location} />} />
    <Route path="/map" component={() => <MapPage prefs={prefs} />} />
    <Route path="/climate" component={() => <ClimatePage prefs={prefs} />} />
    <Route path="/agriculture" component={() => <AgriculturePage prefs={prefs} />} />
    <Route path="/settings" component={() => <SettingsPage prefs={prefs} setPrefs={setPrefs} />} />
    <Route component={NotFound} />
  </Switch></AppShell></RoutedErrorBoundary>;
}
function App() {
  const [prefs, setPrefs] = usePreferences();
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><RoutedApp prefs={prefs} setPrefs={setPrefs} /></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}

export default App;
