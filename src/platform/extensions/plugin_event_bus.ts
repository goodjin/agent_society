/**
 * Plugin Event Bus
 * Implements event-based communication between plugins
 */

import type {
  PluginEvent,
  EventHandler,
  EventFilter,
  ChannelConfig
} from './plugin_types.js';
import { ChannelType } from './plugin_types.js';
import { createNoopModuleLogger } from '../utils/logger/logger.js';

/**
 * Event subscription metadata
 */
interface EventSubscription {
  /** Plugin ID */
  pluginId: string;
  /** Handler function */
  handler: EventHandler;
  /** Optional filter */
  filter?: EventFilter;
  /** Subscription ID */
  id: string;
  /** Whether subscription is active */
  active: boolean;
}

/**
 * Message channel
 */
interface MessageChannel {
  /** Channel configuration */
  config: ChannelConfig;
  /** Channel subscribers */
  subscribers: Set<string>;
  /** Channel messages buffer */
  buffer: PluginEvent[];
  /** Channel creation timestamp */
  createdAt: number;
}

/**
 * Plugin Event Bus
 * Manages event-driven communication between plugins
 */
export class PluginEventBus {
  private subscriptions: Map<string, Set<EventSubscription>> = new Map();
  private channels: Map<string, MessageChannel> = new Map();
  private eventHistory: PluginEvent[] = [];
  private pluginFilters: Map<string, EventFilter[]> = new Map();
  private readonly maxHistorySize = 1000;
  private log: ReturnType<typeof createNoopModuleLogger>;
  private nextSubscriptionId = 0;
  private nextEventId = 0;

  constructor(options?: { logger?: any }) {
    this.log = options?.logger ?? createNoopModuleLogger();
  }

  /**
   * Publish an event to all subscribers
   */
  async publish(event: Omit<PluginEvent, 'id' | 'timestamp'>): Promise<string> {
    const fullEvent: PluginEvent = {
      ...event,
      id: this.generateEventId(),
      timestamp: Date.now()
    };

    // Check if event passes global plugin filters
    if (!this.passesGlobalFilters(fullEvent)) {
      void this.log.debug('Event blocked by plugin filter', { eventType: fullEvent.type, source: fullEvent.source });
      return fullEvent.id;
    }

    // Get subscribers for this event type
    const subscribers = this.subscriptions.get(fullEvent.type) || new Set();

    // Deliver event to each subscriber
    const deliveryPromises: Promise<void>[] = [];
    for (const subscription of subscribers) {
      if (!subscription.active) continue;

      // Check if event has specific target and if this plugin matches
      if (fullEvent.target && fullEvent.target !== subscription.pluginId) {
        continue;
      }

      // Check subscription filter
      if (subscription.filter && !subscription.filter(fullEvent)) {
        continue;
      }

      deliveryPromises.push(this.deliverEvent(subscription, fullEvent));
    }

    // Wait for all deliveries (with timeout protection)
    await Promise.allSettled(deliveryPromises);

    // Add to history
    this.addToHistory(fullEvent);

    void this.log.debug('Event published', {
      eventId: fullEvent.id,
      type: fullEvent.type,
      source: fullEvent.source,
      subscriberCount: deliveryPromises.length
    });

    return fullEvent.id;
  }

  /**
   * Subscribe to events of a specific type
   */
  subscribe(
    pluginId: string,
    eventType: string,
    handler: EventHandler,
    options?: { filter?: EventFilter }
  ): string {
    if (!this.subscriptions.has(eventType)) {
      this.subscriptions.set(eventType, new Set());
    }

    const subscription: EventSubscription = {
      pluginId,
      handler,
      filter: options?.filter,
      id: this.generateSubscriptionId(),
      active: true
    };

    this.subscriptions.get(eventType)!.add(subscription);

    void this.log.debug('Event subscription created', {
      subscriptionId: subscription.id,
      pluginId,
      eventType
    });

    return subscription.id;
  }

  /**
   * Unsubscribe from events
   */
  unsubscribe(subscriptionId: string): boolean {
    for (const [eventType, subscriptions] of this.subscriptions.entries()) {
      for (const subscription of subscriptions) {
        if (subscription.id === subscriptionId) {
          subscriptions.delete(subscription);
          void this.log.debug('Event subscription removed', {
            subscriptionId,
            eventType
          });
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Unsubscribe all handlers for a plugin
   */
  unsubscribeAll(pluginId: string): number {
    let count = 0;
    for (const subscriptions of this.subscriptions.values()) {
      for (const subscription of subscriptions) {
        if (subscription.pluginId === pluginId) {
          subscriptions.delete(subscription);
          count++;
        }
      }
    }
    void this.log.info('All plugin subscriptions removed', { pluginId, count });
    return count;
  }

  /**
   * Add a global event filter for a plugin
   */
  addPluginFilter(pluginId: string, filter: EventFilter): void {
    if (!this.pluginFilters.has(pluginId)) {
      this.pluginFilters.set(pluginId, []);
    }
    this.pluginFilters.get(pluginId)!.push(filter);
    void this.log.debug('Plugin filter added', { pluginId });
  }

  /**
   * Remove all filters for a plugin
   */
  removePluginFilters(pluginId: string): void {
    this.pluginFilters.delete(pluginId);
    void this.log.debug('Plugin filters removed', { pluginId });
  }

  /**
   * Create a message channel
   */
  createChannel(config: ChannelConfig): string {
    const channelId = `${config.type}:${config.name}`;

    if (this.channels.has(channelId)) {
      throw new Error(`Channel already exists: ${channelId}`);
    }

    const channel: MessageChannel = {
      config,
      subscribers: new Set(),
      buffer: [],
      createdAt: Date.now()
    };

    this.channels.set(channelId, channel);

    void this.log.info('Message channel created', { channelId, type: config.type });
    return channelId;
  }

  /**
   * Subscribe to a channel
   */
  subscribeChannel(pluginId: string, channelId: string): boolean {
    const channel = this.channels.get(channelId);
    if (!channel) {
      return false;
    }

    channel.subscribers.add(pluginId);
    void this.log.debug('Plugin subscribed to channel', { pluginId, channelId });
    return true;
  }

  /**
   * Unsubscribe from a channel
   */
  unsubscribeChannel(pluginId: string, channelId: string): boolean {
    const channel = this.channels.get(channelId);
    if (!channel) {
      return false;
    }

    channel.subscribers.delete(pluginId);
    void this.log.debug('Plugin unsubscribed from channel', { pluginId, channelId });
    return true;
  }

  /**
   * Publish to a channel
   */
  async publishToChannel(channelId: string, event: PluginEvent): Promise<void> {
    const channel = this.channels.get(channelId);
    if (!channel) {
      throw new Error(`Channel not found: ${channelId}`);
    }

    // Add to buffer if it's a stream channel
    if (channel.config.type === ChannelType.STREAM) {
      const maxSize = channel.config.bufferSize || 100;
      channel.buffer.push(event);
      if (channel.buffer.length > maxSize) {
        channel.buffer.shift();
      }
    }

    // Deliver to channel subscribers
    const subscribers = this.subscriptions.get(event.type) || new Set();
    const deliveryPromises: Promise<void>[] = [];

    for (const subscription of subscribers) {
      if (!subscription.active || !channel.subscribers.has(subscription.pluginId)) {
        continue;
      }

      deliveryPromises.push(this.deliverEvent(subscription, event));
    }

    await Promise.allSettled(deliveryPromises);

    void this.log.debug('Event published to channel', { channelId, eventId: event.id });
  }

  /**
   * Get channel buffer contents
   */
  getChannelBuffer(channelId: string): PluginEvent[] {
    const channel = this.channels.get(channelId);
    return channel?.buffer.slice() || [];
  }

  /**
   * Delete a channel
   */
  deleteChannel(channelId: string): boolean {
    const result = this.channels.delete(channelId);
    if (result) {
      void this.log.info('Message channel deleted', { channelId });
    }
    return result;
  }

  /**
   * Get event history
   */
  getHistory(eventType?: string, limit?: number): PluginEvent[] {
    let history = this.eventHistory;

    if (eventType) {
      history = history.filter(e => e.type === eventType);
    }

    if (limit) {
      history = history.slice(-limit);
    }

    return history.slice();
  }

  /**
   * Clear event history
   */
  clearHistory(): void {
    this.eventHistory = [];
    void this.log.debug('Event history cleared');
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalSubscriptions: number;
    activeSubscriptions: number;
    totalChannels: number;
    eventHistorySize: number;
    subscriptionsByType: Record<string, number>;
    subscriptionsByPlugin: Record<string, number>;
  } {
    let totalSubscriptions = 0;
    let activeSubscriptions = 0;
    const subscriptionsByType: Record<string, number> = {};
    const subscriptionsByPlugin: Record<string, number> = {};

    for (const [type, subscriptions] of this.subscriptions.entries()) {
      subscriptionsByType[type] = subscriptions.size;
      totalSubscriptions += subscriptions.size;

      for (const subscription of subscriptions) {
        if (subscription.active) {
          activeSubscriptions++;
        }
        subscriptionsByPlugin[subscription.pluginId] = (subscriptionsByPlugin[subscription.pluginId] || 0) + 1;
      }
    }

    return {
      totalSubscriptions,
      activeSubscriptions,
      totalChannels: this.channels.size,
      eventHistorySize: this.eventHistory.length,
      subscriptionsByType,
      subscriptionsByPlugin
    };
  }

  /**
   * Deliver event to subscription handler
   */
  private async deliverEvent(subscription: EventSubscription, event: PluginEvent): Promise<void> {
    try {
      await Promise.race([
        subscription.handler(event),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Handler timeout')), 5000))
      ]);
    } catch (error) {
      void this.log.error('Event handler error', {
        subscriptionId: subscription.id,
        eventId: event.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Check if event passes global plugin filters
   */
  private passesGlobalFilters(event: PluginEvent): boolean {
    const filters = this.pluginFilters.get(event.source);
    if (!filters || filters.length === 0) {
      return true;
    }

    return filters.every(filter => {
      try {
        return filter(event);
      } catch {
        return false;
      }
    });
  }

  /**
   * Add event to history
   */
  private addToHistory(event: PluginEvent): void {
    this.eventHistory.push(event);
    if (this.eventHistory.length > this.maxHistorySize) {
      this.eventHistory.shift();
    }
  }

  /**
   * Generate unique subscription ID
   */
  private generateSubscriptionId(): string {
    return `sub-${Date.now()}-${++this.nextSubscriptionId}`;
  }

  /**
   * Generate unique event ID
   */
  private generateEventId(): string {
    return `evt-${Date.now()}-${++this.nextEventId}`;
  }

  /**
   * Shutdown the event bus
   */
  async shutdown(): Promise<void> {
    this.subscriptions.clear();
    this.channels.clear();
    this.pluginFilters.clear();
    this.eventHistory = [];
    void this.log.info('Event bus shut down');
  }
}
