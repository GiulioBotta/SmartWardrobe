'use client';

// Fork: the top of Wearly's home: the date and, when known, the weather.
import { useLocale } from 'next-intl';
import { usePreferences } from '@/lib/hooks/use-preferences';
import { useWeatherConditionLabel } from '@/lib/hooks/use-translated-constants';
import { useWeather } from '@/lib/hooks/use-weather';
import { formatTemp, type TempUnit } from '@/lib/temperature';

/** "6°C nuvoloso", or null while the weather is unknown. */
export function useWeatherLine(): string | null {
  const locale = useLocale();
  const { data: weather } = useWeather();
  const { data: prefs } = usePreferences();
  const conditionLabel = useWeatherConditionLabel();
  if (!weather) return null;
  const unit: TempUnit = prefs?.temperature_unit === 'fahrenheit' ? 'fahrenheit' : 'celsius';
  return `${formatTemp(weather.temperature, unit)} ${conditionLabel(weather.condition).toLocaleLowerCase(locale)}`;
}

export function dayTitle(day: string, locale: string): string {
  const text = new Date(`${day}T12:00:00`).toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

export function TodayHeading({ today }: { today: string }) {
  const locale = useLocale();
  const weather = useWeatherLine();
  return (
    <div>
      <h1 className="font-serif text-3xl tracking-tight">{dayTitle(today, locale)}</h1>
      {weather && <p className="mt-1 text-muted-foreground">{weather}</p>}
    </div>
  );
}
