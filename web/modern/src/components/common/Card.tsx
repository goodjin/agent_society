import React, { memo } from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  title?: string;
  onClick?: () => void;
}

export const Card: React.FC<CardProps> = memo(({ children, className = '', title, onClick }) => {
  return (
    <div
      className={`bg-white dark:bg-gray-800 rounded-md shadow-md p-6 theme-transition ${className}`}
      onClick={onClick}
    >
      {title && <h3 className="text-lg font-semibold mb-4 text-gray-800 dark:text-gray-100">{title}</h3>}
      {children}
    </div>
  );
});

Card.displayName = 'Card';
