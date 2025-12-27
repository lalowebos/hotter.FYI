interface ApiCallLog {
  timestamp: string;
  url: string;
  method: string;
  status?: number;
  duration: number;
  retries: number;
  success: boolean;
  dataSize?: number;
  error?: string;
}

interface DatabaseLog {
  timestamp: string;
  operation: string;
  table: string;
  locationKey?: string;
  date?: string;
  success: boolean;
  duration: number;
  cacheHit?: boolean;
  itemsAffected?: number;
  error?: string;
}

class Logger {
  private apiCalls: ApiCallLog[] = [];
  private dbOperations: DatabaseLog[] = [];
  private startTimes = new Map<string, number>();

  startTimer(id: string): void {
    this.startTimes.set(id, performance.now());
  }

  getElapsedTime(id: string): number {
    const startTime = this.startTimes.get(id);
    if (!startTime) return 0;
    const elapsed = performance.now() - startTime;
    this.startTimes.delete(id);
    return Math.round(elapsed);
  }

  logApiCall(
    url: string,
    status: number | undefined,
    duration: number,
    retries: number,
    success: boolean,
    dataSize?: number,
    error?: string
  ): void {
    const log: ApiCallLog = {
      timestamp: new Date().toISOString(),
      url: url.split('?')[0],
      method: 'GET',
      status,
      duration,
      retries,
      success,
      dataSize,
      error
    };

    this.apiCalls.push(log);
    this.logToConsole('API Call', log);
  }

  logDatabaseOperation(
    operation: 'select' | 'insert' | 'update' | 'delete',
    table: string,
    duration: number,
    success: boolean,
    cacheHit?: boolean,
    itemsAffected?: number,
    locationKey?: string,
    date?: string,
    error?: string
  ): void {
    const log: DatabaseLog = {
      timestamp: new Date().toISOString(),
      operation,
      table,
      locationKey,
      date,
      success,
      duration,
      cacheHit,
      itemsAffected,
      error
    };

    this.dbOperations.push(log);
    this.logToConsole('Database', log);
  }

  private logToConsole(type: string, log: ApiCallLog | DatabaseLog): void {
    const isDatabaseLog = 'operation' in log;
    const style = isDatabaseLog
      ? 'background: #4CAF50; color: white; padding: 2px 6px; border-radius: 3px; font-weight: bold;'
      : 'background: #2196F3; color: white; padding: 2px 6px; border-radius: 3px; font-weight: bold;';

    if (isDatabaseLog) {
      const dbLog = log as DatabaseLog;
      const statusIcon = dbLog.success ? '✓' : '✗';
      const cacheInfo = dbLog.cacheHit !== undefined
        ? ` | Cache: ${dbLog.cacheHit ? 'HIT' : 'MISS'}`
        : '';

      console.log(
        `%c${type}%c ${statusIcon} ${dbLog.operation.toUpperCase()} ${dbLog.table}${cacheInfo} (${dbLog.duration}ms)`,
        style,
        'color: #4CAF50; font-weight: bold;'
      );

      if (dbLog.locationKey || dbLog.date) {
        console.log(`  Location: ${dbLog.locationKey}, Date: ${dbLog.date}`);
      }
      if (dbLog.itemsAffected !== undefined) {
        console.log(`  Items: ${dbLog.itemsAffected}`);
      }
      if (dbLog.error) {
        console.log(`  Error: ${dbLog.error}`);
      }
    } else {
      const apiLog = log as ApiCallLog;
      const statusIcon = apiLog.success ? '✓' : '✗';
      const retryInfo = apiLog.retries > 0 ? ` | Retries: ${apiLog.retries}` : '';

      console.log(
        `%c${type}%c ${statusIcon} ${apiLog.status || 'N/A'}${retryInfo} (${apiLog.duration}ms)`,
        style,
        `color: ${apiLog.success ? '#2196F3' : '#f44336'}; font-weight: bold;`
      );

      console.log(`  URL: ${apiLog.url}`);
      if (apiLog.dataSize) {
        console.log(`  Data Size: ${this.formatBytes(apiLog.dataSize)}`);
      }
      if (apiLog.error) {
        console.log(`  Error: ${apiLog.error}`);
      }
    }
  }

  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  }

  getStats(): {
    apiCalls: ApiCallLog[];
    dbOperations: DatabaseLog[];
    summary: {
      totalApiCalls: number;
      successfulApiCalls: number;
      totalApiTime: number;
      averageApiTime: number;
      totalRetries: number;
      totalApiDataSize: number;
      totalDbOperations: number;
      dbHits: number;
      dbMisses: number;
      totalDbTime: number;
      averageDbTime: number;
    };
  } {
    const summary = {
      totalApiCalls: this.apiCalls.length,
      successfulApiCalls: this.apiCalls.filter(c => c.success).length,
      totalApiTime: this.apiCalls.reduce((sum, c) => sum + c.duration, 0),
      averageApiTime: this.apiCalls.length > 0
        ? Math.round(this.apiCalls.reduce((sum, c) => sum + c.duration, 0) / this.apiCalls.length)
        : 0,
      totalRetries: this.apiCalls.reduce((sum, c) => sum + c.retries, 0),
      totalApiDataSize: this.apiCalls.reduce((sum, c) => sum + (c.dataSize || 0), 0),
      totalDbOperations: this.dbOperations.length,
      dbHits: this.dbOperations.filter(op => op.cacheHit === true).length,
      dbMisses: this.dbOperations.filter(op => op.cacheHit === false).length,
      totalDbTime: this.dbOperations.reduce((sum, op) => sum + op.duration, 0),
      averageDbTime: this.dbOperations.length > 0
        ? Math.round(this.dbOperations.reduce((sum, op) => sum + op.duration, 0) / this.dbOperations.length)
        : 0
    };

    return {
      apiCalls: this.apiCalls,
      dbOperations: this.dbOperations,
      summary
    };
  }

  printSummary(): void {
    const stats = this.getStats();
    const { summary } = stats;

    console.group('%cPerformance Summary', 'background: #FF9800; color: white; padding: 2px 6px; border-radius: 3px; font-weight: bold;');

    console.group('API Calls');
    console.log(`Total: ${summary.totalApiCalls}`);
    console.log(`Successful: ${summary.successfulApiCalls}/${summary.totalApiCalls}`);
    console.log(`Total Time: ${summary.totalApiTime}ms`);
    console.log(`Average Time: ${summary.averageApiTime}ms`);
    console.log(`Total Retries: ${summary.totalRetries}`);
    console.log(`Total Data: ${this.formatBytes(summary.totalApiDataSize)}`);
    console.groupEnd();

    console.group('Database Operations');
    console.log(`Total: ${summary.totalDbOperations}`);
    console.log(`Cache Hits: ${summary.dbHits}`);
    console.log(`Cache Misses: ${summary.dbMisses}`);
    console.log(`Hit Rate: ${summary.totalDbOperations > 0 ? ((summary.dbHits / summary.totalDbOperations) * 100).toFixed(1) : 0}%`);
    console.log(`Total Time: ${summary.totalDbTime}ms`);
    console.log(`Average Time: ${summary.averageDbTime}ms`);
    console.groupEnd();

    console.groupEnd();
  }

  clear(): void {
    this.apiCalls = [];
    this.dbOperations = [];
    this.startTimes.clear();
  }
}

export const logger = new Logger();
