export type CollectionViewState =
  | 'loading'
  | 'error'
  | 'empty'
  | 'filtered-empty'
  | 'ready';

interface CollectionViewStateInput {
  loading: boolean;
  error?: string | null;
  totalItems: number;
  visibleItems?: number;
}

export function getCollectionViewState({
  loading,
  error,
  totalItems,
  visibleItems = totalItems,
}: CollectionViewStateInput): CollectionViewState {
  if (loading) {
    return 'loading';
  }
  if (error) {
    return 'error';
  }
  if (totalItems === 0) {
    return 'empty';
  }
  if (visibleItems === 0) {
    return 'filtered-empty';
  }
  return 'ready';
}
