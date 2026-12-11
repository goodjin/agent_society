/**
 * Unit Tests for Chart Components
 * Tests for chart rendering, interactions, and functionality
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

// Mock DOM environment
global.DOMParser = window.DOMParser;

// Check for DOM availability
const hasDOM = global.document && global.document.body && typeof global.document.body.appendChild === 'function';

describe('Chart Components', () => {
  let container: HTMLElement;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;

  beforeEach(() => {
    // Skip if DOM is not available
    if (!hasDOM) return;

    // Create test container
    container = document.createElement('div');
    container.id = 'test-container';
    document.body.appendChild(container);

    // Create canvas
    canvas = document.createElement('canvas');
    canvas.id = 'test-canvas';
    canvas.width = 800;
    canvas.height = 600;
    container.appendChild(canvas);

    const context = canvas.getContext('2d');
    if (!context) throw new Error('Failed to get 2D context');
    ctx = context;
  });

  afterEach(() => {
    // Cleanup
    if (!hasDOM || !container) return;
    if (container.parentNode === document.body) {
      document.body.removeChild(container);
    }
  });

  describe('Chart Types', () => {
    it('should create line chart with valid config', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-line',
        type: 'line' as const,
        title: 'Test Line Chart',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 1, y: 10 },
            { x: 2, y: 20 },
            { x: 3, y: 15 },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);

      expect(chart).toBeDefined();
      expect(chart['config'].id).toBe('test-line');
      expect(chart['config'].type).toBe('line');
      expect(chart['config'].datasets.length).toBe(1);

      chart.destroy();
    });

    it('should create bar chart with valid config', async () => {
      const { BarChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-bar',
        type: 'bar' as const,
        title: 'Test Bar Chart',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 1, y: 30 },
            { x: 2, y: 50 },
            { x: 3, y: 40 },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new BarChart(container, config);

      expect(chart).toBeDefined();
      expect(chart['config'].type).toBe('bar');

      chart.destroy();
    });

    it('should create pie chart with valid config', async () => {
      const { PieChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-pie',
        type: 'pie' as const,
        title: 'Test Pie Chart',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 1, y: 25 },
            { x: 2, y: 35 },
            { x: 3, y: 40 },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new PieChart(container, config);

      expect(chart).toBeDefined();
      expect(chart['config'].type).toBe('pie');

      chart.destroy();
    });

    it('should create scatter chart with valid config', async () => {
      const { ScatterChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-scatter',
        type: 'scatter' as const,
        title: 'Test Scatter Chart',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 10, y: 20 },
            { x: 30, y: 40 },
            { x: 50, y: 30 },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new ScatterChart(container, config);

      expect(chart).toBeDefined();
      expect(chart['config'].type).toBe('scatter');

      chart.destroy();
    });

    it('should create heatmap chart with valid config', async () => {
      const { HeatmapChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-heatmap',
        type: 'heatmap' as const,
        title: 'Test Heatmap Chart',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 1, y: 10 },
            { x: 2, y: 50 },
            { x: 3, y: 90 },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new HeatmapChart(container, config);

      expect(chart).toBeDefined();
      expect(chart['config'].type).toBe('heatmap');

      chart.destroy();
    });

    it('should create tree chart with valid config', async () => {
      const { TreeChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-tree',
        type: 'tree' as const,
        title: 'Test Tree Chart',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 'root', y: 0, label: 'Root' },
            { x: 'child1', y: 1, label: 'Child 1' },
            { x: 'child2', y: 1, label: 'Child 2' },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new TreeChart(container, config);

      expect(chart).toBeDefined();
      expect(chart['config'].type).toBe('tree');

      chart.destroy();
    });

    it('should create network chart with valid config', async () => {
      const { NetworkChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-network',
        type: 'network' as const,
        title: 'Test Network Chart',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 'node1', y: 10, label: 'Node 1', metadata: { connections: ['node2', 'node3'] } },
            { x: 'node2', y: 20, label: 'Node 2', metadata: { connections: ['node1'] } },
            { x: 'node3', y: 15, label: 'Node 3', metadata: { connections: ['node1'] } },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new NetworkChart(container, config);

      expect(chart).toBeDefined();
      expect(chart['config'].type).toBe('network');

      chart.destroy();
    });
  });

  describe('Chart Factory', () => {
    it('should create correct chart type via factory', async () => {
      const { ChartFactory } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-factory-line',
        type: 'line' as const,
        title: 'Factory Test',
        datasets: [{
          name: 'Test',
          data: [{ x: 1, y: 10 }],
        }],
        theme: 'light' as const,
      };

      const chart = ChartFactory.create(container, config);

      expect(chart).toBeDefined();
      expect(chart.constructor.name).toBe('LineChart');

      chart.destroy();
    });

    it('should fallback to line chart for unknown type', async () => {
      const { ChartFactory } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-fallback',
        type: 'unknown' as any,
        title: 'Fallback Test',
        datasets: [{
          name: 'Test',
          data: [{ x: 1, y: 10 }],
        }],
        theme: 'light' as const,
      };

      const chart = ChartFactory.create(container, config);

      expect(chart).toBeDefined();
      expect(chart.constructor.name).toBe('LineChart');

      chart.destroy();
    });
  });

  describe('Chart Update', () => {
    it('should update chart data', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-update',
        type: 'line' as const,
        title: 'Update Test',
        datasets: [{
          name: 'Series 1',
          data: [{ x: 1, y: 10 }],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);

      expect(chart['config'].datasets[0].data.length).toBe(1);

      chart.update({
        append: [{ x: 2, y: 20 }],
      });

      expect(chart['config'].datasets[0].data.length).toBe(2);

      chart.destroy();
    });

    it('should clear chart data', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-clear',
        type: 'line' as const,
        title: 'Clear Test',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 1, y: 10 },
            { x: 2, y: 20 },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);

      expect(chart['config'].datasets[0].data.length).toBe(2);

      chart.update({ clear: true });

      expect(chart['config'].datasets[0].data.length).toBe(0);

      chart.destroy();
    });
  });

  describe('Chart Resize', () => {
    it('should resize chart on container resize', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-resize',
        type: 'line' as const,
        title: 'Resize Test',
        datasets: [{
          name: 'Series 1',
          data: [{ x: 1, y: 10 }],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);

      // Change container size
      container.style.width = '400px';
      container.style.height = '300px';

      // Call resize
      chart.resize();

      // Verify canvas was updated
      expect(chart['canvas'].width).toBeGreaterThan(0);
      expect(chart['canvas'].height).toBeGreaterThan(0);

      chart.destroy();
    });
  });

  describe('Chart Theme', () => {
    it('should render light theme correctly', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-light-theme',
        type: 'line' as const,
        title: 'Light Theme Test',
        datasets: [{
          name: 'Series 1',
          data: [{ x: 1, y: 10 }],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);

      expect(chart['config'].theme).toBe('light');
      expect(chart['canvas']).toBeDefined();

      chart.destroy();
    });

    it('should render dark theme correctly', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-dark-theme',
        type: 'line' as const,
        title: 'Dark Theme Test',
        datasets: [{
          name: 'Series 1',
          data: [{ x: 1, y: 10 }],
        }],
        theme: 'dark' as const,
      };

      const chart = new LineChart(container, config);

      expect(chart['config'].theme).toBe('dark');
      expect(chart['canvas']).toBeDefined();

      chart.destroy();
    });
  });

  describe('Chart Colors', () => {
    it('should use custom dataset colors', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const customColor = '#ff0000';
      const config = {
        id: 'test-colors',
        type: 'line' as const,
        title: 'Colors Test',
        datasets: [{
          name: 'Series 1',
          data: [{ x: 1, y: 10 }],
          color: customColor,
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);

      const usedColor = chart['getColor'](config.datasets[0], 0);
      expect(usedColor).toBe(customColor);

      chart.destroy();
    });

    it('should use default colors when not specified', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-default-colors',
        type: 'line' as const,
        title: 'Default Colors Test',
        datasets: [{
          name: 'Series 1',
          data: [{ x: 1, y: 10 }],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);

      const usedColor = chart['getColor'](config.datasets[0], 0);
      expect(usedColor).toMatch(/^#[0-9a-f]{6}$/i);

      chart.destroy();
    });
  });

  describe('Chart Bounds Calculation', () => {
    it('should calculate correct bounds for data', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-bounds',
        type: 'line' as const,
        title: 'Bounds Test',
        datasets: [{
          name: 'Series 1',
          data: [
            { x: 10, y: 20 },
            { x: 30, y: 40 },
            { x: 50, y: 60 },
          ],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);
      const bounds = chart['calculateBounds']();

      expect(bounds.minX).toBe(10);
      expect(bounds.maxX).toBe(50);
      expect(bounds.minY).toBe(20);
      expect(bounds.maxY).toBe(60);

      chart.destroy();
    });

    it('should return default bounds for empty data', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-empty-bounds',
        type: 'line' as const,
        title: 'Empty Bounds Test',
        datasets: [{
          name: 'Series 1',
          data: [],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);
      const bounds = chart['calculateBounds']();

      expect(bounds.minX).toBe(0);
      expect(bounds.maxX).toBe(100);
      expect(bounds.minY).toBe(0);
      expect(bounds.maxY).toBe(100);

      chart.destroy();
    });
  });

  describe('Chart Destruction', () => {
    it('should properly destroy chart', async () => {
      const { LineChart } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-components.js');

      const config = {
        id: 'test-destroy',
        type: 'line' as const,
        title: 'Destroy Test',
        datasets: [{
          name: 'Series 1',
          data: [{ x: 1, y: 10 }],
        }],
        theme: 'light' as const,
      };

      const chart = new LineChart(container, config);

      expect(chart['canvas'].parentElement).toBe(container);

      chart.destroy();

      expect(chart['canvas'].parentElement).toBeNull();
    });
  });
});

describe('Chart Engine', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement('div');
    container.id = 'test-engine-container';
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.removeChild(container);
  });

  it('should create chart engine instance', async () => {
    const { ChartEngine } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-engine.js');

    const engine = ChartEngine.getInstance();

    expect(engine).toBeDefined();
  });

  it('should create chart via engine', async () => {
    const { ChartEngine } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-engine.js');

    const engine = ChartEngine.getInstance();

    const config = {
      id: 'engine-test',
      type: 'line' as const,
      title: 'Engine Test',
      datasets: [{
        name: 'Series 1',
        data: [{ x: 1, y: 10 }],
      }],
      theme: 'light' as const,
    };

    const chartId = engine.createChart(container, config);

    expect(chartId).toBeDefined();
    expect(engine.getChart(chartId)).toBeDefined();

    engine.destroyChart(chartId);
  });

  it('should set theme', async () => {
    const { ChartEngine } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-engine.js');

    const engine = ChartEngine.getInstance();

    engine.setTheme('dark');

    expect(engine.getTheme().name).toBe('Dark');

    engine.setTheme('light');

    expect(engine.getTheme().name).toBe('Light');
  });

  it('should get statistics', async () => {
    const { ChartEngine } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/chart-engine.js');

    const engine = ChartEngine.getInstance();

    const config = {
      id: 'stats-test',
      type: 'line' as const,
      title: 'Stats Test',
      datasets: [{
        name: 'Series 1',
        data: [{ x: 1, y: 10 }],
      }],
      theme: 'light' as const,
    };

    engine.createChart(container, config);

    const stats = engine.getStatistics();

    expect(stats.totalCharts).toBe(1);
    expect(stats.chartsByType.line).toBe(1);

    engine.destroyAllCharts();
  });
});

describe('Advanced Interactions', () => {
  let container: HTMLElement;
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    container = document.createElement('div');
    container.id = 'test-interactions-container';
    document.body.appendChild(container);

    canvas = document.createElement('canvas');
    canvas.id = 'test-interactions-canvas';
    canvas.width = 800;
    canvas.height = 600;
    container.appendChild(canvas);
  });

  afterEach(() => {
    document.body.removeChild(container);
  });

  it('should create advanced interactions', async () => {
    const { AdvancedChartInteractions } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/advanced-interactions.js');

    const config = {
      id: 'interactions-test',
      type: 'line' as const,
      title: 'Interactions Test',
      datasets: [{
        name: 'Series 1',
        data: [{ x: 1, y: 10 }],
      }],
      theme: 'light' as const,
    };

    const interactions = new AdvancedChartInteractions(canvas, config);

    expect(interactions).toBeDefined();
    expect(interactions.getState().scale).toBe(1);

    interactions.destroy();
  });

  it('should handle zoom', async () => {
    const { AdvancedChartInteractions } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/advanced-interactions.js');

    const config = {
      id: 'zoom-test',
      type: 'line' as const,
      title: 'Zoom Test',
      datasets: [{
        name: 'Series 1',
        data: [{ x: 1, y: 10 }],
      }],
      theme: 'light' as const,
    };

    const interactions = new AdvancedChartInteractions(canvas, config);

    // Simulate wheel event
    const wheelEvent = new WheelEvent('wheel', {
      deltaY: -100,
      clientX: 400,
      clientY: 300,
    });

    canvas.dispatchEvent(wheelEvent);

    // Check that zoom was applied
    const state = interactions.getState();
    expect(state.scale).not.toBe(1);

    interactions.destroy();
  });
});

describe('Export Manager', () => {
  it('should export data as CSV', async () => {
    const { ExportManager } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/export-manager.js');

    const manager = ExportManager.getInstance();

    const data = [
      { x: 1, y: 10, name: 'Item 1' },
      { x: 2, y: 20, name: 'Item 2' },
      { x: 3, y: 30, name: 'Item 3' },
    ];

    const result = manager.exportDataAsCSV(data, { filename: 'test-export' });

    expect(result.success).toBe(true);
    expect(result.format).toBe('csv');
  });

  it('should export data as JSON', async () => {
    const { ExportManager } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/export-manager.js');

    const manager = ExportManager.getInstance();

    const data = [
      { x: 1, y: 10 },
      { x: 2, y: 20 },
    ];

    const result = manager.exportDataAsJSON(data, { filename: 'test-export' });

    expect(result.success).toBe(true);
    expect(result.format).toBe('json');
  });

  it('should handle empty data', async () => {
    const { ExportManager } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/export-manager.js');

    const manager = ExportManager.getInstance();

    const result = manager.exportDataAsCSV([], { filename: 'test-empty' });

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });
});

describe('Advanced Data Filter', () => {
  it('should filter data by value', async () => {
    const { AdvancedDataFilter } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/advanced-interactions.js');

    const filter = new AdvancedDataFilter();

    const data = [
      { x: 1, y: 10 },
      { x: 2, y: 20 },
      { x: 3, y: 30 },
    ];

    filter.addFilter('y', '>', 15);

    const filtered = filter.applyFilters(data);

    expect(filtered.length).toBe(2);
    expect(filtered[0].y).toBe(20);
    expect(filtered[1].y).toBe(30);
  });

  it('should clear filters', async () => {
    const { AdvancedDataFilter } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/advanced-interactions.js');

    const filter = new AdvancedDataFilter();

    const data = [
      { x: 1, y: 10 },
      { x: 2, y: 20 },
      { x: 3, y: 30 },
    ];

    filter.addFilter('y', '>', 15);
    let filtered = filter.applyFilters(data);
    expect(filtered.length).toBe(2);

    filter.clearFilters();
    filtered = filter.applyFilters(data);
    expect(filtered.length).toBe(3);
  });

  it('should handle multiple filters', async () => {
    const { AdvancedDataFilter } = await import('/Users/cat/gitee/agent_society/web/js/dashboard/advanced-interactions.js');

    const filter = new AdvancedDataFilter();

    const data = [
      { x: 1, y: 10, category: 'A' },
      { x: 2, y: 20, category: 'B' },
      { x: 3, y: 30, category: 'A' },
    ];

    filter.addFilter('y', '>', 15);
    filter.addFilter('category', '==', 'A');

    const filtered = filter.applyFilters(data);

    expect(filtered.length).toBe(1);
    expect(filtered[0].x).toBe(3);
  });
});
