/**
 * 依赖注入容器 (Dependency Injection Container)
 * 
 * 功能：
 * - 支持三种生命周期：singleton、transient、scoped
 * - 自动依赖注入
 * - 循环依赖检测
 * - 作用域管理（父子容器）
 * - 容器释放机制
 */

/**
 * 服务生命周期类型
 */
export type ServiceLifetime = 'singleton' | 'transient' | 'scoped';

/**
 * 服务工厂函数类型
 */
export type ServiceFactory<T = any> = (container: DIContainer) => T;

/**
 * 服务描述符
 */
interface ServiceDescriptor<T = any> {
  factory: ServiceFactory<T>;
  lifetime: ServiceLifetime;
  instance?: T;
  isResolved?: boolean;
}

/**
 * 服务注册器（支持链式调用）
 */
export class ServiceRegistrar {
  constructor(private readonly container: DIContainer) {}

  /**
   * 注册服务（默认 singleton）
   */
  register<T>(token: string, factory: ServiceFactory<T>, lifetime: ServiceLifetime = 'singleton'): this {
    this.container.register(token, factory, lifetime);
    return this;
  }

  /**
   * 注册单例服务
   */
  singleton<T>(token: string, factory: ServiceFactory<T>): this {
    return this.register(token, factory, 'singleton');
  }

  /**
   * 注册瞬时服务
   */
  transient<T>(token: string, factory: ServiceFactory<T>): this {
    return this.register(token, factory, 'transient');
  }

  /**
   * 注册作用域服务
   */
  scoped<T>(token: string, factory: ServiceFactory<T>): this {
    return this.register(token, factory, 'scoped');
  }
}

/**
 * 依赖注入容器
 */
export class DIContainer {
  private readonly services: Map<string, ServiceDescriptor> = new Map();
  private readonly parent?: DIContainer;
  private disposed: boolean = false;
  private readonly resolutionStack: Set<string> = new Set();

  constructor(parent?: DIContainer) {
    this.parent = parent;
  }

  /**
   * 注册服务
   */
  register<T>(token: string, factory: ServiceFactory<T>, lifetime: ServiceLifetime = 'singleton'): void {
    if (this.disposed) {
      throw new Error('Container has been disposed');
    }

    if (this.services.has(token)) {
      throw new Error(`Service '${token}' is already registered`);
    }

    this.services.set(token, {
      factory,
      lifetime,
      instance: undefined,
      isResolved: false
    });
  }

  /**
   * 解析服务（抛出错误如果服务不存在）
   */
  resolve<T = any>(token: string): T {
    if (this.disposed) {
      throw new Error('Container has been disposed');
    }

    // 循环依赖检测
    if (this.resolutionStack.has(token)) {
      throw new Error(`Circular dependency detected: ${Array.from(this.resolutionStack).join(' -> ')} -> ${token}`);
    }

    this.resolutionStack.add(token);

    try {
      // 检查当前容器
      if (this.services.has(token)) {
        const descriptor = this.services.get(token)!;
        
        // 根据生命周期返回实例
        if (descriptor.lifetime === 'singleton') {
          if (!descriptor.isResolved) {
            descriptor.instance = descriptor.factory(this);
            descriptor.isResolved = true;
          }
          return descriptor.instance as T;
        } else if (descriptor.lifetime === 'scoped') {
          if (!descriptor.isResolved) {
            descriptor.instance = descriptor.factory(this);
            descriptor.isResolved = true;
          }
          return descriptor.instance as T;
        } else {
          // transient - 每次返回新实例
          return descriptor.factory(this) as T;
        }
      }

      // 检查父容器
      if (this.parent) {
        const parentInstance = this.parent.tryResolve<T>(token);
        if (parentInstance !== null) {
          return parentInstance;
        }
      }

      throw new Error(`Service '${token}' is not registered`);
    } finally {
      this.resolutionStack.delete(token);
    }
  }

  /**
   * 尝试解析服务（不存在时返回 null）
   */
  tryResolve<T = any>(token: string): T | null {
    try {
      return this.resolve<T>(token);
    } catch (error) {
      if ((error as Error).message.includes('is not registered')) {
        return null;
      }
      throw error;
    }
  }

  /**
   * 检查服务是否已注册
   */
  has(token: string): boolean {
    return this.services.has(token) || (this.parent?.has(token) ?? false);
  }

  /**
   * 创建子作用域
   */
  createScope(): DIContainer {
    return new DIContainer(this);
  }

  /**
   * 释放容器及其所有服务
   */
  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }

    // 释放所有单例和作用域实例（如果它们有 dispose 方法）
    for (const [token, descriptor] of this.services.entries()) {
      if (descriptor.lifetime !== 'transient' && descriptor.instance) {
        const instance = descriptor.instance as any;
        if (typeof instance.dispose === 'function') {
          try {
            await instance.dispose();
          } catch (error) {
            console.error(`Error disposing service '${token}':`, error);
          }
        }
      }
    }

    this.services.clear();
    this.disposed = true;
  }

  /**
   * 检查容器是否已释放
   */
  isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * 获取所有已注册的服务标识符
   */
  getRegisteredTokens(): string[] {
    const tokens = Array.from(this.services.keys());
    if (this.parent) {
      const parentTokens = this.parent.getRegisteredTokens();
      // 返回并集，避免重复
      return [...new Set([...tokens, ...parentTokens])];
    }
    return tokens;
  }
}

/**
 * Injectable 装饰器（用于类装饰）
 */
export function Injectable(token?: string): ClassDecorator {
  return (target: any) => {
    const serviceToken = token || target.name;
    target.injectableToken = serviceToken;
  };
}

/**
 * 从类创建服务工厂
 */
export function fromClass<T>(ctor: new (...args: any[]) => T): ServiceFactory<T> {
  return (container: DIContainer) => {
    // 简化版本：直接实例化类
    // 实际实现可以通过反射自动注入构造函数参数
    return new ctor();
  };
}
