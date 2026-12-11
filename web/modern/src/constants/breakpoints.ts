/**
 * Responsive breakpoint configuration
 * Matches Tailwind CSS default breakpoints
 */

export const BREAKPOINTS = {
  sm: 640,   // 640px
  md: 768,   // 768px
  lg: 1024,  // 1024px
  xl: 1280,  // 1280px
  '2xl': 1536, // 1536px
} as const;

export type BreakpointKey = keyof typeof BREAKPOINTS;

/**
 * Media query helper functions
 */
export const media = {
  /**
   * Minimum width media query (>= breakpoint)
   */
  up: (breakpoint: BreakpointKey): string => {
    return `@media (min-width: ${BREAKPOINTS[breakpoint]}px)`;
  },

  /**
   * Maximum width media query (< breakpoint)
   */
  down: (breakpoint: BreakpointKey): string => {
    return `@media (max-width: ${BREAKPOINTS[breakpoint] - 1}px)`;
  },

  /**
   * Between two breakpoints
   */
  between: (min: BreakpointKey, max: BreakpointKey): string => {
    return `@media (min-width: ${BREAKPOINTS[min]}px) and (max-width: ${BREAKPOINTS[max] - 1}px)`;
  },

  /**
   * Only at specific breakpoint
   */
  only: (breakpoint: BreakpointKey): string => {
    const keys = Object.keys(BREAKPOINTS) as BreakpointKey[];
    const index = keys.indexOf(breakpoint);
    const nextBreakpoint = keys[index + 1];

    if (!nextBreakpoint) {
      return media.up(breakpoint);
    }

    return media.between(breakpoint, nextBreakpoint);
  },
} as const;

/**
 * Check if window width matches breakpoint
 */
export const checkBreakpoint = (
  breakpoint: BreakpointKey,
  windowWidth: number = window.innerWidth
): boolean => {
  return windowWidth >= BREAKPOINTS[breakpoint];
};

/**
 * Get current breakpoint based on window width
 * Returns the largest breakpoint that the window width meets or exceeds
 */
export const getCurrentBreakpoint = (
  windowWidth: number = window.innerWidth
): BreakpointKey => {
  const keys = Object.keys(BREAKPOINTS) as BreakpointKey[];

  // Find the largest breakpoint that the window width meets or exceeds
  for (let i = keys.length - 1; i >= 0; i--) {
    if (windowWidth >= BREAKPOINTS[keys[i]]) {
      return keys[i];
    }
  }

  // If window is smaller than all breakpoints, return the smallest
  return keys[0];
};
