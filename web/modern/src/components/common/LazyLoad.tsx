/**
 * LazyLoad Component
 * Delays rendering of components until they are visible in the viewport
 */

import React, { useRef, useState, useEffect } from 'react';
import type { ReactNode } from 'react';

interface LazyLoadProps {
  /**
   * Content to render when visible
   */
  children: ReactNode;

  /**
   * Content to show while waiting for visibility
   * @default <div />
   */
  placeholder?: ReactNode;

  /**
   * Offset distance from viewport to trigger load (in pixels)
   * Positive values trigger before element enters viewport
   * @default 0
   */
  offset?: number;

  /**
   * Height of the placeholder element
   * Used to reserve space before content loads
   * @default 300
   */
  height?: number;

  /**
   * Custom class name for the container
   */
  className?: string;

  /**
   * Disable lazy loading and render immediately
   * @default false
   */
  disable?: boolean;

  /**
   * Trigger offset as a percentage of element height
   * @default false
   */
  usePercentage?: boolean;

  /**
   * Callback when component becomes visible
   */
  onVisible?: () => void;

  /**
   * Once visible, always stay visible (don't unlazy when scrolling away)
   * @default true
   */
  once?: boolean;
}

function LazyLoad({
  children,
  placeholder = <div />,
  offset = 0,
  height = 300,
  className = '',
  disable = false,
  usePercentage = false,
  onVisible,
  once = true,
}: LazyLoadProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(disable);
  const [hasBeenVisible, setHasBeenVisible] = useState(disable);

  useEffect(() => {
    if (disable || (once && hasBeenVisible)) {
      return;
    }

    const element = ref.current;
    if (!element) return;

    // Check if Intersection Observer is available
    if (typeof IntersectionObserver === 'undefined') {
      // Fallback: show content immediately if IntersectionObserver not available
      setIsVisible(true);
      setHasBeenVisible(true);
      onVisible?.();
      return;
    }

    let observerOffset = offset;
    if (usePercentage) {
      observerOffset = (offset / 100) * element.offsetHeight;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          setHasBeenVisible(true);
          onVisible?.();

          if (once) {
            observer.disconnect();
          }
        } else if (!once) {
          setIsVisible(false);
        }
      },
      {
        rootMargin: `${observerOffset}px`,
        threshold: 0,
      }
    );

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [offset, disable, once, hasBeenVisible, onVisible, usePercentage]);

  // If disable is true, render children immediately
  if (disable || (once && hasBeenVisible)) {
    return <>{children}</>;
  }

  return (
    <div
      ref={ref}
      className={className}
      style={{
        minHeight: height,
        display: 'block',
      }}
    >
      {isVisible ? children : placeholder}
    </div>
  );
}

/**
 * Memoized version of LazyLoad
 */
export const MemoizedLazyLoad = React.memo(LazyLoad) as typeof LazyLoad;

/**
 * LazyLoad for images with fade-in animation
 */
interface LazyImageProps extends Omit<LazyLoadProps, 'children' | 'height'> {
  src: string;
  alt: string;
  width?: string | number;
  height?: number;
  className?: string;
  imageClassName?: string;
  onLoad?: () => void;
  onError?: () => void;
}

export function LazyImage({
  src,
  alt,
  width = '100%',
  height = 300,
  className = '',
  imageClassName = '',
  onLoad,
  onError,
  ...lazyLoadProps
}: LazyImageProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  const handleLoad = () => {
    setIsLoaded(true);
    onLoad?.();
  };

  const handleError = () => {
    setHasError(true);
    onError?.();
  };

  return (
    <LazyLoad
      {...lazyLoadProps}
      className={className}
      placeholder={
        <div
          style={{
            width,
            height,
            backgroundColor: '#f3f4f6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '4px',
          }}
        >
          <span className="text-gray-400 text-sm">加载中...</span>
        </div>
      }
    >
      {!hasError ? (
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          className={`${imageClassName} transition-opacity duration-300 ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          }`}
          onLoad={handleLoad}
          onError={handleError}
        />
      ) : (
        <div
          style={{
            width,
            height,
            backgroundColor: '#fee2e2',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '4px',
            color: '#ef4444',
          }}
        >
          <span className="text-sm">加载失败</span>
        </div>
      )}
    </LazyLoad>
  );
}

/**
 * LazyLoad component for route-level code splitting
 */
interface LazyComponentProps {
  factory: () => Promise<{ default: React.ComponentType<any> }>;
  fallback?: ReactNode;
}

export function LazyComponent({ factory, fallback }: LazyComponentProps) {
  const [Component, setComponent] = useState<React.ComponentType<any> | null>(null);

  useEffect(() => {
    factory().then((module) => {
      setComponent(() => module.default);
    });
  }, [factory]);

  if (!Component) {
    return <>{fallback}</>;
  }

  return <Component />;
}

export default LazyLoad;
