import { createClient } from '@supabase/supabase-js';
import { logger } from '../utils/logger';

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL || '',
  import.meta.env.VITE_SUPABASE_ANON_KEY || ''
);

export interface CachedWeatherData {
  recentData: any;
  midData: any;
  oldData: any;
}

const createLocationKey = (latitude: number, longitude: number): string => {
  return `${latitude.toFixed(4)}_${longitude.toFixed(4)}`;
};

export const getWeatherFromCache = async (
  latitude: number,
  longitude: number,
  dateString: string
): Promise<CachedWeatherData | null> => {
  const timerId = `cache_get_${Date.now()}_${Math.random()}`;
  logger.startTimer(timerId);
  const locationKey = createLocationKey(latitude, longitude);

  try {
    const { data, error } = await supabase
      .from('weather_cache')
      .select('weather_data')
      .eq('location_key', locationKey)
      .eq('date', dateString)
      .maybeSingle();

    const duration = logger.getElapsedTime(timerId);

    if (error) {
      logger.logDatabaseOperation(
        'select',
        'weather_cache',
        duration,
        false,
        false,
        0,
        locationKey,
        dateString,
        error.message
      );
      return null;
    }

    if (!data) {
      logger.logDatabaseOperation(
        'select',
        'weather_cache',
        duration,
        true,
        false,
        0,
        locationKey,
        dateString
      );
      return null;
    }

    logger.logDatabaseOperation(
      'select',
      'weather_cache',
      duration,
      true,
      true,
      1,
      locationKey,
      dateString
    );

    return data.weather_data as CachedWeatherData;
  } catch (err) {
    const duration = logger.getElapsedTime(timerId);
    logger.logDatabaseOperation(
      'select',
      'weather_cache',
      duration,
      false,
      false,
      0,
      locationKey,
      dateString,
      err instanceof Error ? err.message : 'Unknown error'
    );
    return null;
  }
};

export const saveWeatherToCache = async (
  latitude: number,
  longitude: number,
  dateString: string,
  weatherData: CachedWeatherData
): Promise<void> => {
  const timerId = `cache_save_${Date.now()}_${Math.random()}`;
  logger.startTimer(timerId);
  const locationKey = createLocationKey(latitude, longitude);

  try {
    const { error } = await supabase
      .from('weather_cache')
      .upsert({
        location_key: locationKey,
        date: dateString,
        weather_data: weatherData,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      }, {
        onConflict: 'location_key,date'
      });

    const duration = logger.getElapsedTime(timerId);

    if (error) {
      logger.logDatabaseOperation(
        'insert',
        'weather_cache',
        duration,
        false,
        undefined,
        1,
        locationKey,
        dateString,
        error.message
      );
      return;
    }

    logger.logDatabaseOperation(
      'insert',
      'weather_cache',
      duration,
      true,
      undefined,
      1,
      locationKey,
      dateString
    );
  } catch (err) {
    const duration = logger.getElapsedTime(timerId);
    logger.logDatabaseOperation(
      'insert',
      'weather_cache',
      duration,
      false,
      undefined,
      0,
      locationKey,
      dateString,
      err instanceof Error ? err.message : 'Unknown error'
    );
  }
};

export const clearExpiredCache = async (): Promise<void> => {
  const timerId = `cache_cleanup_${Date.now()}_${Math.random()}`;
  logger.startTimer(timerId);

  try {
    const { error, count } = await supabase
      .from('weather_cache')
      .delete()
      .lt('expires_at', new Date().toISOString())
      .select('id', { count: 'exact' });

    const duration = logger.getElapsedTime(timerId);

    if (error) {
      logger.logDatabaseOperation(
        'delete',
        'weather_cache',
        duration,
        false,
        undefined,
        0,
        undefined,
        undefined,
        error.message
      );
      return;
    }

    logger.logDatabaseOperation(
      'delete',
      'weather_cache',
      duration,
      true,
      undefined,
      count || 0
    );
  } catch (err) {
    const duration = logger.getElapsedTime(timerId);
    logger.logDatabaseOperation(
      'delete',
      'weather_cache',
      duration,
      false,
      undefined,
      0,
      undefined,
      undefined,
      err instanceof Error ? err.message : 'Unknown error'
    );
  }
};
