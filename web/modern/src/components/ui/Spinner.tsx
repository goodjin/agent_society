type SpinnerSize = 'sm' | 'md' | 'lg' | 'xl';
type SpinnerVariant = 'default' | 'primary' | 'white';

interface SpinnerProps {
  size?: SpinnerSize;
  variant?: SpinnerVariant;
  className?: string;
}

const Spinner = ({
  size = 'md',
  variant = 'default',
  className = '',
}: SpinnerProps) => {
  const sizeClasses: Record<SpinnerSize, string> = {
    sm: 'h-4 w-4 border-2',
    md: 'h-8 w-8 border-3',
    lg: 'h-12 w-12 border-4',
    xl: 'h-16 w-16 border-[5px]',
  };

  const variantClasses: Record<SpinnerVariant, string> = {
    default: 'border-gray-300 border-t-blue-600 dark:border-gray-600 dark:border-t-blue-400 theme-transition',
    primary: 'border-blue-200 border-t-blue-600 dark:border-blue-800 dark:border-t-blue-400 theme-transition',
    white: 'border-white/30 border-t-white',
  };

  return (
    <div
      className={`
        inline-block
        rounded-full
        animate-spin
        ${sizeClasses[size]}
        ${variantClasses[variant]}
        ${className}
      `}
      role="status"
      aria-label="Loading"
    >
      <span className="sr-only">Loading...</span>
    </div>
  );
};

export default Spinner;
