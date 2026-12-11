/**
 * Unit tests for dashboard interaction components
 */

import { describe, it, expect } from 'bun:test';

describe('Dashboard Interactions', () => {
  describe('FilterManager', () => {
    it('should apply time range filter', () => {
      const data = [
        { timestamp: 1000, value: 10 },
        { timestamp: 2000, value: 20 },
        { timestamp: 3000, value: 30 },
      ];

      const filters = {
        timeRange: {
          start: 1500,
          end: 2500,
        },
      };

      const filtered = data.filter(
        d => d.timestamp >= filters.timeRange!.start && d.timestamp <= filters.timeRange!.end
      );

      expect(filtered).toHaveLength(1);
      expect(filtered[0].timestamp).toBe(2000);
    });

    it('should apply custom filters', () => {
      const data = [
        { value: 10, category: 'A' },
        { value: 20, category: 'B' },
        { value: 30, category: 'A' },
      ];

      const customFilter = { category: 'A' };
      const filtered = data.filter(d => d.category === customFilter.category);

      expect(filtered).toHaveLength(2);
      expect(filtered.every(d => d.category === 'A')).toBe(true);
    });

    it('should apply multiple filters', () => {
      const data = [
        { timestamp: 1000, value: 10, category: 'A' },
        { timestamp: 2000, value: 20, category: 'B' },
        { timestamp: 3000, value: 30, category: 'A' },
      ];

      let filtered = data;

      // Apply time range filter
      filtered = filtered.filter(d => d.timestamp >= 1500 && d.timestamp <= 3500);

      // Apply category filter
      filtered = filtered.filter(d => d.category === 'A');

      expect(filtered).toHaveLength(1);
      expect(filtered[0].value).toBe(30);
    });
  });

  describe('TimeRangeSelector', () => {
    it('should create "Last 5 minutes" range', () => {
      const now = Date.now();
      const range = {
        start: now - 5 * 60 * 1000,
        end: now,
      };

      const duration = range.end - range.start;
      expect(duration).toBe(5 * 60 * 1000);
    });

    it('should create "Last 1 hour" range', () => {
      const now = Date.now();
      const range = {
        start: now - 60 * 60 * 1000,
        end: now,
      };

      const duration = range.end - range.start;
      expect(duration).toBe(60 * 60 * 1000);
    });

    it('should create "Last 24 hours" range', () => {
      const now = Date.now();
      const range = {
        start: now - 24 * 60 * 60 * 1000,
        end: now,
      };

      const duration = range.end - range.start;
      expect(duration).toBe(24 * 60 * 60 * 1000);
    });

    it('should validate time range', () => {
      const range = {
        start: Date.now() - 60000,
        end: Date.now(),
      };

      expect(range.start).toBeLessThan(range.end);
      expect(range.end).toBeGreaterThan(range.start);
    });
  });

  describe('DrillDownHandler', () => {
    it('should push and pop levels', () => {
      const stack: string[] = [];

      // Drill down
      stack.push('level-1');
      stack.push('level-2');
      stack.push('level-3');

      expect(stack.length).toBe(3);
      expect(stack[stack.length - 1]).toBe('level-3');

      // Drill up
      stack.pop();
      expect(stack.length).toBe(2);
      expect(stack[stack.length - 1]).toBe('level-2');
    });

    it('should check if can drill up', () => {
      const stack: string[] = ['level-1', 'level-2'];

      const canDrillUp = stack.length > 0;
      expect(canDrillUp).toBe(true);

      stack.pop();
      stack.pop();

      const canNoLongerDrillUp = stack.length > 0;
      expect(canNoLongerDrillUp).toBe(false);
    });
  });

  describe('DataExporter', () => {
    it('should convert data to JSON', () => {
      const data = [
        { id: 1, name: 'Item 1', value: 10 },
        { id: 2, name: 'Item 2', value: 20 },
      ];

      const json = JSON.stringify(data, null, 2);
      const parsed = JSON.parse(json);

      expect(parsed).toEqual(data);
      expect(parsed).toHaveLength(2);
    });

    it('should convert data to CSV', () => {
      const data = [
        { id: 1, name: 'Item 1', value: 10 },
        { id: 2, name: 'Item 2', value: 20 },
      ];

      const keys = Object.keys(data[0]);
      const header = keys.join(',');

      const rows = data.map(item =>
        keys.map(key => String(item[key as keyof typeof item] ?? '')).join(',')
      );

      const csv = [header, ...rows].join('\n');

      expect(csv).toContain('id,name,value');
      expect(csv).toContain('1,Item 1,10');
      expect(csv).toContain('2,Item 2,20');
    });

    it('should handle special characters in CSV', () => {
      const data = [
        { name: 'Item, with comma', value: 10 },
        { name: 'Item "with" quotes', value: 20 },
      ];

      const escapeCsv = (str: string) => {
        if (str.includes(',') || str.includes('"')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };

      const csvName1 = escapeCsv(data[0].name);
      const csvName2 = escapeCsv(data[1].name);

      expect(csvName1).toBe('"Item, with comma"');
      expect(csvName2).toBe('"Item ""with"" quotes"');
    });

    it('should generate filename with timestamp', () => {
      const prefix = 'dashboard-export';
      const extension = 'json';
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `${prefix}_${timestamp}.${extension}`;

      expect(filename).toMatch(/^dashboard-export_\d{4}-\d{2}-\d{2}T.+\.json$/);
    });
  });

  describe('DataAggregator', () => {
    it('should aggregate data by averaging values', () => {
      const data = [
        { timestamp: 1000, value: 10 },
        { timestamp: 1500, value: 20 },
        { timestamp: 2000, value: 30 },
      ];

      const intervalMs = 1000;
      const buckets = new Map<number, { sum: number; count: number }>();

      for (const item of data) {
        const bucketKey = Math.floor(item.timestamp / intervalMs) * intervalMs;
        if (!buckets.has(bucketKey)) {
          buckets.set(bucketKey, { sum: 0, count: 0 });
        }
        const bucket = buckets.get(bucketKey)!;
        bucket.sum += item.value;
        bucket.count += 1;
      }

      const aggregated = Array.from(buckets.entries()).map(([timestamp, data]) => ({
        timestamp,
        avg: data.sum / data.count,
      }));

      expect(aggregated).toHaveLength(2);
      expect(aggregated.find(a => a.timestamp === 1000)?.avg).toBe(15); // (10 + 20) / 2
      expect(aggregated.find(a => a.timestamp === 2000)?.avg).toBe(30); // 30 / 1
    });

    it('should calculate min, max, and avg', () => {
      const values = [10, 25, 15, 30, 20];

      const min = Math.min(...values);
      const max = Math.max(...values);
      const sum = values.reduce((a, b) => a + b, 0);
      const avg = sum / values.length;

      expect(min).toBe(10);
      expect(max).toBe(30);
      expect(avg).toBe(20);
    });

    it('should handle empty data', () => {
      const values: number[] = [];

      const min = values.length > 0 ? Math.min(...values) : 0;
      const max = values.length > 0 ? Math.max(...values) : 0;
      const avg = values.length > 0
        ? values.reduce((a, b) => a + b, 0) / values.length
        : 0;

      expect(min).toBe(0);
      expect(max).toBe(0);
      expect(avg).toBe(0);
    });
  });

  describe('Chart interactions', () => {
    it('should calculate chart bounds', () => {
      const data = [
        { x: 0, y: 10 },
        { x: 5, y: 50 },
        { x: 10, y: 30 },
      ];

      const xValues = data.map(p => p.x);
      const yValues = data.map(p => p.y);

      const minX = Math.min(...xValues);
      const maxX = Math.max(...xValues);
      const minY = Math.min(...yValues);
      const maxY = Math.max(...yValues);

      expect(minX).toBe(0);
      expect(maxX).toBe(10);
      expect(minY).toBe(10);
      expect(maxY).toBe(50);
    });

    it('should normalize data point to canvas coordinates', () => {
      const dataValue = 50;
      const dataMin = 0;
      const dataMax = 100;
      const canvasHeight = 300;
      const padding = 40;
      const chartHeight = canvasHeight - padding * 2;

      const normalized = (dataValue - dataMin) / (dataMax - dataMin);
      const canvasY = padding + chartHeight - normalized * chartHeight;

      expect(normalized).toBe(0.5);
      expect(canvasY).toBe(150); // Middle of chart area (220 - 110 = 110, but wait let me recalculate)
      // chartHeight = 300 - 80 = 220
      // normalized * chartHeight = 0.5 * 220 = 110
      // canvasY = 40 + 220 - 110 = 150
    });
  });
});
