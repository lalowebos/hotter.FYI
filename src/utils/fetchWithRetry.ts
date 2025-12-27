import { logger } from './logger';

interface FetchOptions {
  maxRetries?: number;
  initialDelay?: number;
  signal?: AbortSignal;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_INITIAL_DELAY = 500;

export class FetchError extends Error {
  constructor(
    public statusCode: number | null,
    public isRetryable: boolean,
    message: string
  ) {
    super(message);
    this.name = 'FetchError';
  }
}

const isRetryableStatus = (status: number): boolean => {
  return status === 429 || status >= 500;
};

const delay = (ms: number): Promise<void> => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

export const fetchWithRetry = async (
  url: string,
  options: FetchOptions = {}
): Promise<any> => {
  const {
    maxRetries = DEFAULT_MAX_RETRIES,
    initialDelay = DEFAULT_INITIAL_DELAY,
    signal
  } = options;

  const timerId = `fetch_${Date.now()}_${Math.random()}`;
  logger.startTimer(timerId);

  let lastError: Error | null = null;
  let delayMs = initialDelay;
  let response: Response | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      response = await fetch(url, { signal });

      if (!response.ok) {
        const isRetryable = isRetryableStatus(response.status);
        const error = new FetchError(
          response.status,
          isRetryable,
          `API request failed with status ${response.status}`
        );

        if (!isRetryable || attempt === maxRetries) {
          const duration = logger.getElapsedTime(timerId);
          logger.logApiCall(
            url,
            response.status,
            duration,
            attempt,
            false,
            undefined,
            error.message
          );
          throw error;
        }

        lastError = error;
        await delay(delayMs);
        delayMs *= 2;
        continue;
      }

      const data = await response.json();

      if (!data) {
        throw new FetchError(
          null,
          false,
          'API returned empty response'
        );
      }

      const duration = logger.getElapsedTime(timerId);
      const dataSize = JSON.stringify(data).length;
      logger.logApiCall(
        url,
        response.status,
        duration,
        attempt,
        true,
        dataSize
      );

      return data;
    } catch (err) {
      if (err instanceof FetchError) {
        lastError = err;
        if (!err.isRetryable || attempt === maxRetries) {
          const duration = logger.getElapsedTime(timerId);
          logger.logApiCall(
            url,
            err.statusCode || undefined,
            duration,
            attempt,
            false,
            undefined,
            err.message
          );
          throw err;
        }
        await delay(delayMs);
        delayMs *= 2;
        continue;
      }

      if (err instanceof Error && err.name === 'AbortError') {
        const duration = logger.getElapsedTime(timerId);
        logger.logApiCall(
          url,
          undefined,
          duration,
          attempt,
          false,
          undefined,
          'Request was cancelled'
        );
        throw new FetchError(null, false, 'Request was cancelled');
      }

      const networkError = new FetchError(
        null,
        true,
        err instanceof Error ? err.message : 'Network error'
      );

      if (attempt === maxRetries) {
        const duration = logger.getElapsedTime(timerId);
        logger.logApiCall(
          url,
          undefined,
          duration,
          attempt,
          false,
          undefined,
          networkError.message
        );
        throw networkError;
      }

      lastError = networkError;
      await delay(delayMs);
      delayMs *= 2;
    }
  }

  const duration = logger.getElapsedTime(timerId);
  logger.logApiCall(
    url,
    undefined,
    duration,
    maxRetries,
    false,
    undefined,
    'Unknown error'
  );

  throw lastError || new FetchError(null, false, 'Unknown error');
};
