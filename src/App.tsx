import { useState, useEffect, useRef } from 'react';
import { TrendingUp, TrendingDown, MapPin, Search, Loader2, Cloud, CloudRain, CloudSnow, Sun, Wind, Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { LocationAutocomplete, LocationResult } from './components/LocationAutocomplete';
import { setCookie, getCookie } from './utils/cookies';
import { getWeatherFromCache, saveWeatherToCache } from './services/weatherCache';
import { fetchWithRetry } from './utils/fetchWithRetry';

interface WeatherData {
  currentHigh: number;
  currentLow: number;
  currentTemp: number;
  recentAvgHigh: number;
  recentAvgLow: number;
  midAvgHigh: number;
  midAvgLow: number;
  oldAvgHigh: number;
  oldAvgLow: number;
  recentRecordHigh: number;
  recentRecordLow: number;
  midRecordHigh: number;
  midRecordLow: number;
  oldRecordHigh: number;
  oldRecordLow: number;
  recentRecordHighDate: string;
  recentRecordLowDate: string;
  midRecordHighDate: string;
  midRecordLowDate: string;
  oldRecordHighDate: string;
  oldRecordLowDate: string;
  location: string;
  isAboveAverage: boolean;
  timezone: string;
  weatherCode: number;
}

interface SelectedLocation {
  latitude: number;
  longitude: number;
  name: string;
  country: string;
  countryCode: string;
  admin1?: string;
}

function App() {
  const [location, setLocation] = useState('');
  const [selectedLocationData, setSelectedLocationData] = useState<SelectedLocation | null>(null);
  const [weatherData, setWeatherData] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isCelsius, setIsCelsius] = useState(false);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [isDesktop, setIsDesktop] = useState(window.innerWidth >= 640);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const dateNavigationDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const isFetchingRef = useRef(false);

  const convertToC = (fahrenheit: number): number => {
    return (fahrenheit - 32) * 5 / 9;
  };

  const formatTemp = (fahrenheit: number): string => {
    const temp = isCelsius ? convertToC(fahrenheit) : fahrenheit;
    return temp.toFixed(1);
  };

  const getCoordinates = async (locationName: string) => {
    const response = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(locationName)}&count=1&language=en&format=json`
    );
    const data = await response.json();

    if (!data.results || data.results.length === 0) {
      throw new Error('Location not found');
    }

    return {
      latitude: data.results[0].latitude,
      longitude: data.results[0].longitude,
      name: data.results[0].name,
      country: data.results[0].country,
      countryCode: data.results[0].country_code
    };
  };

  const fetchWeatherForCoords = async (coords: SelectedLocation, targetDate: Date = new Date()) => {
    if (isFetchingRef.current) {
      return;
    }

    isFetchingRef.current = true;
    setLoading(true);
    setError('');

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    try {
      setCookie('lastLocation', JSON.stringify(coords), 365);
      setIsCelsius(coords.countryCode.toUpperCase() !== 'US');

      const dateString = targetDate.toISOString().split('T')[0];
      const isToday = dateString === new Date().toISOString().split('T')[0];
      const today = targetDate;
      const currentYear = today.getFullYear();

      let currentHigh: number;
      let currentLow: number;
      let currentTemp: number;
      let timezone: string;
      let weatherCode: number;

      if (isToday) {
        const currentData = await fetchWithRetry(
          `https://api.open-meteo.com/v1/forecast?latitude=${coords.latitude}&longitude=${coords.longitude}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto&forecast_days=1`,
          { signal: abortControllerRef.current?.signal }
        );

        if (!currentData?.daily?.temperature_2m_max || !currentData?.current) {
          throw new Error('Invalid current weather data received');
        }

        currentHigh = currentData.daily.temperature_2m_max[0];
        currentLow = currentData.daily.temperature_2m_min[0];
        currentTemp = currentData.current.temperature_2m;
        timezone = currentData.timezone;
        weatherCode = currentData.current.weather_code;
      } else {
        const historicalData = await fetchWithRetry(
          `https://archive-api.open-meteo.com/v1/archive?latitude=${coords.latitude}&longitude=${coords.longitude}&start_date=${dateString}&end_date=${dateString}&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto`,
          { signal: abortControllerRef.current?.signal }
        );

        if (!historicalData?.daily?.temperature_2m_max || historicalData.daily.temperature_2m_max.length === 0) {
          throw new Error('No historical weather data available for this date');
        }

        currentHigh = historicalData.daily.temperature_2m_max[0];
        currentLow = historicalData.daily.temperature_2m_min[0];
        currentTemp = (currentHigh + currentLow) / 2;
        timezone = historicalData.timezone;
        weatherCode = 0;
      }

      const recentStartYear = currentYear - 10;
      const midStartYear = currentYear - 20;
      const midEndYear = currentYear - 10;
      const oldStartYear = currentYear - 30;
      const oldEndYear = currentYear - 20;

      const getDayOfYear = (date: Date) => {
        const start = new Date(date.getFullYear(), 0, 0);
        const diff = date.getTime() - start.getTime();
        const oneDay = 1000 * 60 * 60 * 24;
        return Math.floor(diff / oneDay);
      };

      const isWithinWindow = (dateString: string, targetDayOfYear: number) => {
        const date = new Date(dateString);
        const dayOfYear = getDayOfYear(date);
        const diff = Math.abs(dayOfYear - targetDayOfYear);
        return diff <= 7 || diff >= 358;
      };

      const targetDayOfYear = getDayOfYear(today);

      const cachedData = await getWeatherFromCache(coords.latitude, coords.longitude, dateString);

      let recentData, midData, oldData;

      if (cachedData) {
        recentData = cachedData.recentData;
        midData = cachedData.midData;
        oldData = cachedData.oldData;
      } else {
        recentData = await fetchWithRetry(
          `https://archive-api.open-meteo.com/v1/archive?latitude=${coords.latitude}&longitude=${coords.longitude}&start_date=${recentStartYear}-01-01&end_date=${currentYear - 1}-12-31&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto`,
          { signal: abortControllerRef.current?.signal }
        );

        midData = await fetchWithRetry(
          `https://archive-api.open-meteo.com/v1/archive?latitude=${coords.latitude}&longitude=${coords.longitude}&start_date=${midStartYear}-01-01&end_date=${midEndYear}-12-31&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto`,
          { signal: abortControllerRef.current?.signal }
        );

        oldData = await fetchWithRetry(
          `https://archive-api.open-meteo.com/v1/archive?latitude=${coords.latitude}&longitude=${coords.longitude}&start_date=${oldStartYear}-01-01&end_date=${oldEndYear}-12-31&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto`,
          { signal: abortControllerRef.current?.signal }
        );

        await saveWeatherToCache(coords.latitude, coords.longitude, dateString, {
          recentData,
          midData,
          oldData
        });
      }

      if (!recentData?.daily?.time || recentData.daily.time.length === 0) {
        throw new Error('Failed to fetch recent weather data');
      }
      if (!midData?.daily?.time || midData.daily.time.length === 0) {
        throw new Error('Failed to fetch mid-range weather data');
      }
      if (!oldData?.daily?.time || oldData.daily.time.length === 0) {
        throw new Error('Failed to fetch historical weather data');
      }

      const recentWindowData = recentData.daily.time
        .map((date: string, index: number) => ({
          date,
          high: recentData.daily.temperature_2m_max[index],
          low: recentData.daily.temperature_2m_min[index]
        }))
        .filter((entry: any) => isWithinWindow(entry.date, targetDayOfYear));

      if (recentWindowData.length === 0) {
        throw new Error('No weather data available for the selected date');
      }

      const recentHighs = recentWindowData.filter((entry: any) => entry.high !== null).map((entry: any) => entry.high);
      const recentAvgHigh = recentHighs.length > 0 ? recentHighs.reduce((sum: number, temp: number) => sum + temp, 0) / recentHighs.length : 0;
      const recentRecordHighEntry = recentWindowData.reduce((max: any, entry: any) =>
        (entry.high !== null && (max === null || entry.high > max.high)) ? entry : max, null);
      const recentRecordHigh = recentRecordHighEntry?.high || 0;
      const recentRecordHighDate = recentRecordHighEntry?.date || '';

      const recentLows = recentWindowData.filter((entry: any) => entry.low !== null).map((entry: any) => entry.low);
      const recentAvgLow = recentLows.length > 0 ? recentLows.reduce((sum: number, temp: number) => sum + temp, 0) / recentLows.length : 0;
      const recentRecordLowEntry = recentWindowData.reduce((min: any, entry: any) =>
        (entry.low !== null && (min === null || entry.low < min.low)) ? entry : min, null);
      const recentRecordLow = recentRecordLowEntry?.low || 0;
      const recentRecordLowDate = recentRecordLowEntry?.date || '';

      const midWindowData = midData.daily.time
        .map((date: string, index: number) => ({
          date,
          high: midData.daily.temperature_2m_max[index],
          low: midData.daily.temperature_2m_min[index]
        }))
        .filter((entry: any) => isWithinWindow(entry.date, targetDayOfYear));

      const midHighs = midWindowData.filter((entry: any) => entry.high !== null).map((entry: any) => entry.high);
      const midAvgHigh = midHighs.length > 0 ? midHighs.reduce((sum: number, temp: number) => sum + temp, 0) / midHighs.length : 0;
      const midRecordHighEntry = midWindowData.reduce((max: any, entry: any) =>
        (entry.high !== null && (max === null || entry.high > max.high)) ? entry : max, null);
      const midRecordHigh = midRecordHighEntry?.high || 0;
      const midRecordHighDate = midRecordHighEntry?.date || '';

      const midLows = midWindowData.filter((entry: any) => entry.low !== null).map((entry: any) => entry.low);
      const midAvgLow = midLows.length > 0 ? midLows.reduce((sum: number, temp: number) => sum + temp, 0) / midLows.length : 0;
      const midRecordLowEntry = midWindowData.reduce((min: any, entry: any) =>
        (entry.low !== null && (min === null || entry.low < min.low)) ? entry : min, null);
      const midRecordLow = midRecordLowEntry?.low || 0;
      const midRecordLowDate = midRecordLowEntry?.date || '';

      const oldWindowData = oldData.daily.time
        .map((date: string, index: number) => ({
          date,
          high: oldData.daily.temperature_2m_max[index],
          low: oldData.daily.temperature_2m_min[index]
        }))
        .filter((entry: any) => isWithinWindow(entry.date, targetDayOfYear));

      const oldHighs = oldWindowData.filter((entry: any) => entry.high !== null).map((entry: any) => entry.high);
      const oldAvgHigh = oldHighs.length > 0 ? oldHighs.reduce((sum: number, temp: number) => sum + temp, 0) / oldHighs.length : 0;
      const oldRecordHighEntry = oldWindowData.reduce((max: any, entry: any) =>
        (entry.high !== null && (max === null || entry.high > max.high)) ? entry : max, null);
      const oldRecordHigh = oldRecordHighEntry?.high || 0;
      const oldRecordHighDate = oldRecordHighEntry?.date || '';

      const oldLows = oldWindowData.filter((entry: any) => entry.low !== null).map((entry: any) => entry.low);
      const oldAvgLow = oldLows.length > 0 ? oldLows.reduce((sum: number, temp: number) => sum + temp, 0) / oldLows.length : 0;
      const oldRecordLowEntry = oldWindowData.reduce((min: any, entry: any) =>
        (entry.low !== null && (min === null || entry.low < min.low)) ? entry : min, null);
      const oldRecordLow = oldRecordLowEntry?.low || 0;
      const oldRecordLowDate = oldRecordLowEntry?.date || '';

      setWeatherData({
        currentHigh,
        currentLow,
        currentTemp,
        recentAvgHigh,
        recentAvgLow,
        midAvgHigh,
        midAvgLow,
        oldAvgHigh,
        oldAvgLow,
        recentRecordHigh,
        recentRecordLow,
        midRecordHigh,
        midRecordLow,
        oldRecordHigh,
        oldRecordLow,
        recentRecordHighDate,
        recentRecordLowDate,
        midRecordHighDate,
        midRecordLowDate,
        oldRecordHighDate,
        oldRecordLowDate,
        location: coords.admin1 ? `${coords.name}, ${coords.admin1}, ${coords.country}` : `${coords.name}, ${coords.country}`,
        isAboveAverage: currentHigh > recentAvgHigh,
        timezone,
        weatherCode
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to fetch weather data');
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  };

  const fetchWeatherData = async () => {
    if (!location.trim()) {
      setError('Please enter a location');
      return;
    }

    try {
      let coords: SelectedLocation;

      if (selectedLocationData) {
        coords = selectedLocationData;
      } else {
        const geocodedData = await getCoordinates(location);
        coords = geocodedData;
      }

      await fetchWeatherForCoords(coords);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch weather data');
      setLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      fetchWeatherData();
    }
  };

  const handleUnitToggle = () => {
    setIsCelsius(!isCelsius);
  };

  const handleLocationChange = (value: string) => {
    setLocation(value);
    setSelectedLocationData(null);
  };

  const handleLocationSelect = async (locationData: LocationResult) => {
    const coords: SelectedLocation = {
      latitude: locationData.latitude,
      longitude: locationData.longitude,
      name: locationData.name,
      country: locationData.country,
      countryCode: locationData.country_code,
      admin1: locationData.admin1
    };

    setSelectedLocationData(coords);
    await fetchWeatherForCoords(coords, selectedDate);
  };

  const handlePreviousDay = () => {
    const newDate = new Date(selectedDate);
    newDate.setDate(newDate.getDate() - 1);
    setSelectedDate(newDate);

    if (dateNavigationDebounceRef.current) {
      clearTimeout(dateNavigationDebounceRef.current);
    }

    dateNavigationDebounceRef.current = setTimeout(() => {
      if (selectedLocationData) {
        fetchWeatherForCoords(selectedLocationData, newDate);
      }
    }, 300);
  };

  const handleNextDay = () => {
    const newDate = new Date(selectedDate);
    newDate.setDate(newDate.getDate() + 1);
    const today = new Date();

    if (newDate <= today) {
      setSelectedDate(newDate);

      if (dateNavigationDebounceRef.current) {
        clearTimeout(dateNavigationDebounceRef.current);
      }

      dateNavigationDebounceRef.current = setTimeout(() => {
        if (selectedLocationData) {
          fetchWeatherForCoords(selectedLocationData, newDate);
        }
      }, 300);
    }
  };

  const handleDateSelect = (dateString: string) => {
    const newDate = new Date(dateString + 'T12:00:00');
    setSelectedDate(newDate);
    setShowDatePicker(false);

    if (dateNavigationDebounceRef.current) {
      clearTimeout(dateNavigationDebounceRef.current);
    }

    dateNavigationDebounceRef.current = setTimeout(() => {
      if (selectedLocationData) {
        fetchWeatherForCoords(selectedLocationData, newDate);
      }
    }, 300);
  };

  useEffect(() => {
    const loadSavedLocation = async () => {
      try {
        const savedLocationCookie = getCookie('lastLocation');
        if (savedLocationCookie && isInitialLoad) {
          const savedLocation: SelectedLocation = JSON.parse(savedLocationCookie);
          const locationString = savedLocation.admin1
            ? `${savedLocation.name}, ${savedLocation.admin1}, ${savedLocation.country}`
            : `${savedLocation.name}, ${savedLocation.country}`;

          setLocation(locationString);
          setSelectedLocationData(savedLocation);
          await fetchWeatherForCoords(savedLocation);
          setIsInitialLoad(false);
        } else {
          setIsInitialLoad(false);
        }
      } catch (err) {
        setIsInitialLoad(false);
      }
    };

    loadSavedLocation();
  }, []);

  useEffect(() => {
    const handleResize = () => {
      const newIsDesktop = window.innerWidth >= 640;
      if (newIsDesktop !== isDesktop) {
        setIsDesktop(newIsDesktop);
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isDesktop]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (showDatePicker) {
        const target = event.target as HTMLElement;
        if (!target.closest('.date-picker-container')) {
          setShowDatePicker(false);
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showDatePicker]);

  useEffect(() => {
    return () => {
      if (dateNavigationDebounceRef.current) {
        clearTimeout(dateNavigationDebounceRef.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const getWeatherIcon = (code: number) => {
    if (code === 0) return <Sun className="w-8 h-8 text-yellow-400" />;
    if (code >= 1 && code <= 3) return <Cloud className="w-8 h-8 text-gray-400" />;
    if (code >= 51 && code <= 67) return <CloudRain className="w-8 h-8 text-blue-400" />;
    if (code >= 71 && code <= 77) return <CloudSnow className="w-8 h-8 text-blue-200" />;
    if (code >= 80 && code <= 99) return <CloudRain className="w-8 h-8 text-blue-400" />;
    return <Wind className="w-8 h-8 text-gray-400" />;
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center p-4">
      <div className="absolute inset-0">
        <img
          src="/1850-_Warming_stripes_-_global_average_surface_temperature.svg"
          alt="Global warming stripes"
          className="w-full h-full object-fill"
        />
      </div>
      <div className="w-full max-w-2xl relative z-10">
        <div className="bg-white rounded-3xl shadow-xl py-4 sm:py-8 px-4 sm:px-8">
          <p className="text-center text-gray-600 mb-4 sm:mb-6">
            how freaky is the temperature today vs the past?
          </p>

          <div className="flex flex-row gap-2 mb-4 sm:mb-6">
            <LocationAutocomplete
              value={location}
              onChange={handleLocationChange}
              onSelect={setLocation}
              onSelectLocation={handleLocationSelect}
              onKeyPress={handleKeyPress}
              placeholder="Enter city name (e.g., New York)"
            />
            <button
              onClick={fetchWeatherData}
              disabled={loading}
              className="bg-blue-500 hover:bg-blue-600 text-white px-6 py-3 rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span className="hidden sm:inline">Loading</span>
                </>
              ) : (
                <>
                  <Search className="w-5 h-5" />
                  <span className="hidden sm:inline">Check</span>
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="bg-red-50 border-2 border-red-200 rounded-xl p-4 mb-6">
              <p className="text-red-700 text-center font-medium">{error}</p>
            </div>
          )}

          {weatherData && (() => {
            const currentTemp = isCelsius ? convertToC(weatherData.currentTemp) : weatherData.currentTemp;
            const currentLow = isCelsius ? convertToC(weatherData.currentLow) : weatherData.currentLow;
            const currentHigh = isCelsius ? convertToC(weatherData.currentHigh) : weatherData.currentHigh;
            const recentLow = isCelsius ? convertToC(weatherData.recentAvgLow) : weatherData.recentAvgLow;
            const recentHigh = isCelsius ? convertToC(weatherData.recentAvgHigh) : weatherData.recentAvgHigh;
            const midLow = isCelsius ? convertToC(weatherData.midAvgLow) : weatherData.midAvgLow;
            const midHigh = isCelsius ? convertToC(weatherData.midAvgHigh) : weatherData.midAvgHigh;
            const oldLow = isCelsius ? convertToC(weatherData.oldAvgLow) : weatherData.oldAvgLow;
            const oldHigh = isCelsius ? convertToC(weatherData.oldAvgHigh) : weatherData.oldAvgHigh;
            const recentRecordHigh = isCelsius ? convertToC(weatherData.recentRecordHigh) : weatherData.recentRecordHigh;
            const recentRecordLow = isCelsius ? convertToC(weatherData.recentRecordLow) : weatherData.recentRecordLow;
            const midRecordHigh = isCelsius ? convertToC(weatherData.midRecordHigh) : weatherData.midRecordHigh;
            const midRecordLow = isCelsius ? convertToC(weatherData.midRecordLow) : weatherData.midRecordLow;
            const oldRecordHigh = isCelsius ? convertToC(weatherData.oldRecordHigh) : weatherData.oldRecordHigh;
            const oldRecordLow = isCelsius ? convertToC(weatherData.oldRecordLow) : weatherData.oldRecordLow;

            const minTemp = isDesktop
              ? Math.min(currentLow, recentLow, midLow, oldLow, recentRecordLow, midRecordLow, oldRecordLow) - 1
              : Math.min(currentLow, recentLow, midLow, oldLow) - 1;
            const maxTemp = isDesktop
              ? Math.max(currentHigh, recentHigh, midHigh, oldHigh, recentRecordHigh, midRecordHigh, oldRecordHigh) + 1
              : Math.max(currentHigh, recentHigh, midHigh, oldHigh) + 1;
            const tempRange = maxTemp - minTemp;

            const getPosition = (temp: number) => ((temp - minTemp) / tempRange) * 100;
            const getWidth = (low: number, high: number) => ((high - low) / tempRange) * 100;

            const getLocalTime = (timezone: string) => {
              const now = new Date();
              const localTime = new Date(now.toLocaleString('en-US', { timeZone: timezone }));
              return localTime.getHours();
            };

            const getFormattedTime = (timezone: string) => {
              const now = new Date();
              return now.toLocaleString('en-US', {
                timeZone: timezone,
                hour: 'numeric',
                minute: '2-digit',
                hour12: true
              });
            };

            const getVerbTense = () => {
              const hour = getLocalTime(weatherData.timezone);
              if (hour >= 18) return 'was';
              if (hour < 11) return 'will be';
              return 'is';
            };

            const formatDate = (dateString: string) => {
              const date = new Date(dateString);
              return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            };

            const verb = getVerbTense();
            const currentTime = getFormattedTime(weatherData.timezone);

            const formatDisplayDate = () => {
              const today = new Date();
              const dateString = selectedDate.toISOString().split('T')[0];
              const todayString = today.toISOString().split('T')[0];

              if (dateString === todayString) {
                return 'Today';
              }

              const yesterday = new Date(today);
              yesterday.setDate(yesterday.getDate() - 1);
              if (dateString === yesterday.toISOString().split('T')[0]) {
                return 'Yesterday';
              }

              return selectedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            };

            return (
              <div className="relative py-12">
                <div className="text-center mb-12">
                  <div className="flex items-center justify-center gap-2 mb-4">
                    <button
                      onClick={handlePreviousDay}
                      disabled={loading}
                      className="p-2 hover:bg-gray-100 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      title="Previous day"
                    >
                      <ChevronLeft className="w-5 h-5 text-gray-600" />
                    </button>

                    <div className="relative date-picker-container">
                      <button
                        onClick={() => setShowDatePicker(!showDatePicker)}
                        disabled={loading}
                        className="p-2 hover:bg-gray-100 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Select date"
                      >
                        <Calendar className="w-5 h-5 text-gray-600" />
                      </button>

                      {showDatePicker && (
                        <div className="absolute top-full mt-2 bg-white rounded-lg shadow-xl border-2 border-gray-200 p-3 z-50 left-1/2 transform -translate-x-1/2">
                          <input
                            type="date"
                            max={new Date().toISOString().split('T')[0]}
                            value={selectedDate.toISOString().split('T')[0]}
                            onChange={(e) => handleDateSelect(e.target.value)}
                            className="border border-gray-300 rounded px-3 py-2 text-sm"
                          />
                        </div>
                      )}
                    </div>

                    <button
                      onClick={handleNextDay}
                      disabled={selectedDate.toISOString().split('T')[0] === new Date().toISOString().split('T')[0] || loading}
                      className="p-2 hover:bg-gray-100 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      title="Next day"
                    >
                      <ChevronRight className="w-5 h-5 text-gray-600" />
                    </button>
                  </div>

                  <h2 className="text-3xl font-bold text-gray-800 mb-2">
                    {formatDisplayDate()} {weatherData.location} {verb} {' '}
                    {weatherData.isAboveAverage ? (
                      <>
                        <span className="text-red-600">{(Math.abs(currentHigh - recentHigh)).toFixed(1)}°{isCelsius ? 'C' : 'F'} hotter</span> than average.
                      </>
                    ) : (
                      <>
                        <span className="text-blue-600">{(Math.abs(currentHigh - recentHigh)).toFixed(1)}°{isCelsius ? 'C' : 'F'} colder</span> than average.
                      </>
                    )}
                  </h2>
                </div>

                <div className="relative flex items-center justify-center">
                  <div className="relative space-y-8 w-full max-w-4xl">
                    <div
                      className="absolute bg-yellow-400 w-1 z-0"
                      style={{
                        left: `${getPosition(currentTemp)}%`,
                        top: '200px',
                        bottom: '-100vh',
                        transform: 'translateX(-50%)'
                      }}
                    />
                    <div className="flex flex-col items-center justify-center gap-6">
                      <div className="relative z-10 bg-gray-800 text-white rounded-3xl px-8 py-6 shadow-2xl border-8 border-gray-800">
                        <p className="text-center text-sm mb-2 opacity-90">Current Temperature ({currentTime})</p>
                        <div className="flex items-center justify-center gap-4">
                          <p className="text-6xl font-bold text-center">
                            <span className="border-b-4 border-yellow-400">{formatTemp(weatherData.currentTemp)}°{isCelsius ? 'C' : 'F'}</span>
                          </p>
                          {getWeatherIcon(weatherData.weatherCode)}
                        </div>
                      </div>

                      <div className="w-full relative" style={{ height: '100px' }}>
                        <div className="relative w-full h-16">
                          <div
                            className="absolute bg-gray-800 rounded-2xl px-3 py-3 flex flex-col items-center justify-center text-white"
                            style={{
                              left: `${getPosition(currentLow)}%`,
                              width: `${getWidth(currentLow, currentHigh)}%`,
                            }}
                          >
                            <div className="text-xs font-semibold mb-2 opacity-90">{formatDisplayDate()}</div>
                            <div className="flex items-center justify-between w-full">
                              <div className="text-center">
                                <div className="text-base font-bold whitespace-nowrap">{formatTemp(weatherData.currentLow)}°{isCelsius ? 'C' : 'F'}</div>
                                <div className="text-xs opacity-70">min avg</div>
                              </div>
                              <div className="text-center">
                                <div className="text-base font-bold whitespace-nowrap">{formatTemp(weatherData.currentHigh)}°{isCelsius ? 'C' : 'F'}</div>
                                <div className="text-xs opacity-70">max avg</div>
                              </div>
                            </div>
                            <div
                              className="absolute top-0 bottom-0 w-1 bg-yellow-400 rounded-full"
                              style={{
                                left: `${((currentTemp - currentLow) / (currentHigh - currentLow)) * 100}%`,
                                transform: 'translateX(-50%)'
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-center">
                      <div className="w-full relative" style={{ height: '100px' }}>
                        <div className="relative w-full h-16">
                          <div
                            className="absolute bg-gray-300 bg-opacity-70 rounded-2xl px-3 py-3 flex flex-col items-center justify-center text-gray-700"
                            style={{
                              left: `${getPosition(recentLow)}%`,
                              width: `${getWidth(recentLow, recentHigh)}%`,
                            }}
                          >
                            <p className="text-center text-gray-600 font-medium text-xs mb-2">10 years ago</p>
                            <div className="flex items-center justify-between w-full">
                              <div className="text-center">
                                <div className="text-base font-bold whitespace-nowrap">{formatTemp(weatherData.recentAvgLow)}°{isCelsius ? 'C' : 'F'}</div>
                                <div className="text-xs opacity-70">min avg</div>
                              </div>
                              <div className="text-center">
                                <div className="text-base font-bold whitespace-nowrap">{formatTemp(weatherData.recentAvgHigh)}°{isCelsius ? 'C' : 'F'}</div>
                                <div className="text-xs opacity-70">max avg</div>
                              </div>
                            </div>
                          </div>
                          <div
                            className="absolute border-t-2 border-dashed border-red-500 pointer-events-none hidden sm:block"
                            style={{
                              left: `${getPosition(recentLow) + getWidth(recentLow, recentHigh)}%`,
                              width: `${getPosition(recentRecordHigh) - (getPosition(recentLow) + getWidth(recentLow, recentHigh))}%`,
                              top: '50%',
                              transform: 'translateY(-50%)'
                            }}
                          />
                          <div
                            className="absolute border-t-2 border-dashed border-blue-500 pointer-events-none hidden sm:block"
                            style={{
                              left: `${getPosition(recentRecordLow)}%`,
                              width: `${getPosition(recentLow) - getPosition(recentRecordLow)}%`,
                              top: '50%',
                              transform: 'translateY(-50%)'
                            }}
                          />
                          <div className="group absolute hidden sm:block" style={{
                            left: `${getPosition(recentRecordHigh)}%`,
                            top: '50%',
                            transform: 'translate(-50%, -50%)'
                          }}>
                            <div className="w-2 h-8 bg-red-500 rounded-full cursor-pointer z-10 relative" />
                            <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                              <div className="font-semibold">Record High</div>
                              <div>{formatTemp(weatherData.recentRecordHigh)}°{isCelsius ? 'C' : 'F'}</div>
                              <div className="text-xs text-gray-300">{formatDate(weatherData.recentRecordHighDate)}</div>
                            </div>
                          </div>
                          <div className="group absolute hidden sm:block" style={{
                            left: `${getPosition(recentRecordLow)}%`,
                            top: '50%',
                            transform: 'translate(-50%, -50%)'
                          }}>
                            <div className="w-2 h-8 bg-blue-500 rounded-full cursor-pointer z-10 relative" />
                            <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                              <div className="font-semibold">Record Low</div>
                              <div>{formatTemp(weatherData.recentRecordLow)}°{isCelsius ? 'C' : 'F'}</div>
                              <div className="text-xs text-gray-300">{formatDate(weatherData.recentRecordLowDate)}</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-center">
                      <div className="w-full relative" style={{ height: '100px' }}>
                        <div className="relative w-full h-16">
                          <div
                            className="absolute bg-gray-400 bg-opacity-60 rounded-2xl px-3 py-3 flex flex-col items-center justify-center text-gray-700"
                            style={{
                              left: `${getPosition(midLow)}%`,
                              width: `${getWidth(midLow, midHigh)}%`,
                            }}
                          >
                            <p className="text-center text-gray-600 font-medium text-xs mb-2">20 years ago</p>
                            <div className="flex items-center justify-between w-full">
                              <div className="text-center">
                                <div className="text-base font-bold whitespace-nowrap">{formatTemp(weatherData.midAvgLow)}°{isCelsius ? 'C' : 'F'}</div>
                                <div className="text-xs opacity-70">min avg</div>
                              </div>
                              <div className="text-center">
                                <div className="text-base font-bold whitespace-nowrap">{formatTemp(weatherData.midAvgHigh)}°{isCelsius ? 'C' : 'F'}</div>
                                <div className="text-xs opacity-70">max avg</div>
                              </div>
                            </div>
                          </div>
                          <div
                            className="absolute border-t-2 border-dashed border-red-500 pointer-events-none hidden sm:block"
                            style={{
                              left: `${getPosition(midLow) + getWidth(midLow, midHigh)}%`,
                              width: `${getPosition(midRecordHigh) - (getPosition(midLow) + getWidth(midLow, midHigh))}%`,
                              top: '50%',
                              transform: 'translateY(-50%)'
                            }}
                          />
                          <div
                            className="absolute border-t-2 border-dashed border-blue-500 pointer-events-none hidden sm:block"
                            style={{
                              left: `${getPosition(midRecordLow)}%`,
                              width: `${getPosition(midLow) - getPosition(midRecordLow)}%`,
                              top: '50%',
                              transform: 'translateY(-50%)'
                            }}
                          />
                          <div className="group absolute hidden sm:block" style={{
                            left: `${getPosition(midRecordHigh)}%`,
                            top: '50%',
                            transform: 'translate(-50%, -50%)'
                          }}>
                            <div className="w-2 h-8 bg-red-500 rounded-full cursor-pointer z-10 relative" />
                            <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                              <div className="font-semibold">Record High</div>
                              <div>{formatTemp(weatherData.midRecordHigh)}°{isCelsius ? 'C' : 'F'}</div>
                              <div className="text-xs text-gray-300">{formatDate(weatherData.midRecordHighDate)}</div>
                            </div>
                          </div>
                          <div className="group absolute hidden sm:block" style={{
                            left: `${getPosition(midRecordLow)}%`,
                            top: '50%',
                            transform: 'translate(-50%, -50%)'
                          }}>
                            <div className="w-2 h-8 bg-blue-500 rounded-full cursor-pointer z-10 relative" />
                            <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                              <div className="font-semibold">Record Low</div>
                              <div>{formatTemp(weatherData.midRecordLow)}°{isCelsius ? 'C' : 'F'}</div>
                              <div className="text-xs text-gray-300">{formatDate(weatherData.midRecordLowDate)}</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-center">
                      <div className="w-full relative" style={{ height: '100px' }}>
                        <div className="relative w-full h-16">
                          <div
                            className="absolute bg-gray-300 bg-opacity-70 rounded-2xl px-3 py-3 flex flex-col items-center justify-center text-gray-700"
                            style={{
                              left: `${getPosition(oldLow)}%`,
                              width: `${getWidth(oldLow, oldHigh)}%`,
                            }}
                          >
                            <p className="text-center text-gray-600 font-medium text-xs mb-2">30 years ago</p>
                            <div className="flex items-center justify-between w-full">
                              <div className="text-center">
                                <div className="text-base font-bold whitespace-nowrap">{formatTemp(weatherData.oldAvgLow)}°{isCelsius ? 'C' : 'F'}</div>
                                <div className="text-xs opacity-70">min avg</div>
                              </div>
                              <div className="text-center">
                                <div className="text-base font-bold whitespace-nowrap">{formatTemp(weatherData.oldAvgHigh)}°{isCelsius ? 'C' : 'F'}</div>
                                <div className="text-xs opacity-70">max avg</div>
                              </div>
                            </div>
                          </div>
                          <div
                            className="absolute border-t-2 border-dashed border-red-500 pointer-events-none hidden sm:block"
                            style={{
                              left: `${getPosition(oldLow) + getWidth(oldLow, oldHigh)}%`,
                              width: `${getPosition(oldRecordHigh) - (getPosition(oldLow) + getWidth(oldLow, oldHigh))}%`,
                              top: '50%',
                              transform: 'translateY(-50%)'
                            }}
                          />
                          <div
                            className="absolute border-t-2 border-dashed border-blue-500 pointer-events-none hidden sm:block"
                            style={{
                              left: `${getPosition(oldRecordLow)}%`,
                              width: `${getPosition(oldLow) - getPosition(oldRecordLow)}%`,
                              top: '50%',
                              transform: 'translateY(-50%)'
                            }}
                          />
                          <div className="group absolute hidden sm:block" style={{
                            left: `${getPosition(oldRecordHigh)}%`,
                            top: '50%',
                            transform: 'translate(-50%, -50%)'
                          }}>
                            <div className="w-2 h-8 bg-red-500 rounded-full cursor-pointer z-10 relative" />
                            <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                              <div className="font-semibold">Record High</div>
                              <div>{formatTemp(weatherData.oldRecordHigh)}°{isCelsius ? 'C' : 'F'}</div>
                              <div className="text-xs text-gray-300">{formatDate(weatherData.oldRecordHighDate)}</div>
                            </div>
                          </div>
                          <div className="group absolute hidden sm:block" style={{
                            left: `${getPosition(oldRecordLow)}%`,
                            top: '50%',
                            transform: 'translate(-50%, -50%)'
                          }}>
                            <div className="w-2 h-8 bg-blue-500 rounded-full cursor-pointer z-10 relative" />
                            <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                              <div className="font-semibold">Record Low</div>
                              <div>{formatTemp(weatherData.oldRecordLow)}°{isCelsius ? 'C' : 'F'}</div>
                              <div className="text-xs text-gray-300">{formatDate(weatherData.oldRecordLowDate)}</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        <div className="mt-6">
          <p className="text-gray-500 text-sm">
            Data provided by Open-Meteo.com
          </p>
        </div>
      </div>

      <button
        onClick={handleUnitToggle}
        className="fixed bottom-6 right-6 bg-white rounded-full shadow-lg px-4 py-2 flex items-center gap-2 hover:shadow-xl transition-shadow z-50"
      >
        <span className={`text-sm font-medium ${!isCelsius ? 'text-blue-600' : 'text-gray-400'}`}>°F</span>
        <div className="w-px h-4 bg-gray-300" />
        <span className={`text-sm font-medium ${isCelsius ? 'text-blue-600' : 'text-gray-400'}`}>°C</span>
      </button>
    </div>
  );
}

export default App;
