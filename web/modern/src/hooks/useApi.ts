import { useState, useEffect } from 'react';
import { api } from '../services/api';

/**
 * Custom hook for making API requests
 */
export function useApi<T>(endpoint: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      setLoading(true);
      setError(null);

      const result = await api.get<T>(endpoint);

      if (!cancelled) {
        if (result.success && result.data) {
          setData(result.data);
        } else {
          setError(result.error || 'An error occurred');
        }
        setLoading(false);
      }
    };

    fetchData();

    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  return { data, loading, error };
}

/**
 * Custom hook for mutation operations
 */
export function useMutation<T>() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = async (
    endpoint: string,
    method: 'POST' | 'PUT' | 'DELETE',
    body?: unknown
  ): Promise<T | null> => {
    setLoading(true);
    setError(null);

    const result = await (method === 'POST'
      ? api.post<T>(endpoint, body)
      : method === 'PUT'
      ? api.put<T>(endpoint, body)
      : api.delete<T>(endpoint));

    setLoading(false);

    if (result.success && result.data) {
      return result.data;
    } else {
      setError(result.error || 'An error occurred');
      return null;
    }
  };

  return { mutate, loading, error };
}
