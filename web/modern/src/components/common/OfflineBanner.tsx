import React from 'react';

interface OfflineBannerProps {
  isOnline: boolean;
  show?: boolean;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ isOnline, show = true }) => {
  if (!show || isOnline) {
    return null;
  }

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] bg-yellow-500 text-white px-4 py-3 shadow-lg">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 bg-white rounded-full animate-pulse" />
          <span className="font-medium">You are currently offline</span>
        </div>
        <button
          onClick={() => window.location.reload()}
          className="px-4 py-1 bg-white text-yellow-600 rounded-md text-sm font-medium hover:bg-yellow-50 transition-colors"
        >
          Retry
        </button>
      </div>
    </div>
  );
};

export default OfflineBanner;
