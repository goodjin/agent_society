import { useState, useEffect } from 'react';
import type { Store } from '../store';

/**
 * Custom hook to subscribe to store changes
 */
export function useStore<T>(store: Store<T>): T {
  const [state, setState] = useState(() => store.getState());

  useEffect(() => {
    const unsubscribe = store.subscribe(() => {
      setState(store.getState());
    });

    return unsubscribe;
  }, [store]);

  return state;
}
