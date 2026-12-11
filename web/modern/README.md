# Agent Society Web

Modern frontend application for Agent Society platform, built with Vite + React + TypeScript.

## Project Overview

Agent Society Web is a modern web application that provides a comprehensive interface for managing agents, tasks, artifacts, and system monitoring. The application features real-time updates through WebSocket connections, a responsive design with dark mode support, and a modular architecture for maintainability.

## Tech Stack

### Core
- **Vite 7.2+** - Lightning-fast build tool and dev server with HMR
- **React 19.2** - Latest React with improved concurrent rendering
- **TypeScript 5.9** - Type-safe development with strict mode enabled
- **React Router 7.13** - Client-side routing with nested routes

### Styling & UI
- **Tailwind CSS 4.1+** - Utility-first CSS framework with PostCSS integration
- **Lucide React** - Beautiful, consistent icon library
- **Heroicons** - Additional icon set for UI components

### Code Quality
- **ESLint 9** - Next-gen linting with TypeScript support
- **Prettier 3.8** - Code formatting and consistency
- **TypeScript ESLint** - TypeScript-specific linting rules

## Project Structure

```
src/
├── assets/              # Static assets (images, fonts, etc.)
├── components/          # Reusable UI components
│   ├── agents/         # Agent-related components (AgentCard, AgentList, etc.)
│   ├── artifacts/      # Artifact management components
│   ├── common/         # Shared components (Modal, Card, VirtualList)
│   ├── layout/         # Layout components (Header, Sidebar, Layout)
│   ├── monitoring/     # Monitoring and metrics components
│   ├── settings/       # Settings page components
│   ├── tasks/          # Task management components
│   └── ui/             # Base UI components (Button, Toast, Badge, Spinner)
├── constants/          # Application constants (API endpoints, UI config, theme)
├── hooks/              # Custom React hooks
├── pages/              # Page-level components (Dashboard, Agents, Tasks, etc.)
├── services/           # External service integrations (API, WebSocket)
├── store/              # State management
├── types/              # TypeScript type definitions
└── utils/              # Utility functions (validation, formatting, clipboard)
```

## Getting Started

### Prerequisites

- Node.js 20+ or 18+
- npm, yarn, or pnpm

### Installation

```bash
# Install dependencies
npm install
```

### Environment Configuration

Copy `.env.example` to `.env` and configure your environment variables:

```bash
cp .env.example .env
```

### Development

```bash
# Start development server (http://localhost:5173)
npm run dev

# Start with specific port
npm run dev -- --port 3000
```

### Build

```bash
# Build for production
npm run build

# Preview production build
npm run preview
```

## Available Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start development server with HMR |
| `npm run build` | Build for production (TypeScript + Vite) |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Run ESLint to check code quality |
| `npm run lint:fix` | Auto-fix ESLint errors |
| `npm run format` | Format code with Prettier |
| `npm run format:check` | Check code formatting |

## Development Guide

### Path Aliases

The project uses path aliases for cleaner imports:

```typescript
// Instead of:
import { Card } from '../../../components/ui/Card'

// Use:
import { Card } from '@/components/ui/Card'
```

Available aliases:
- `@/*` - Points to `src/*`

### Component Guidelines

1. **Use TypeScript** - All components must have proper type definitions
2. **Functional Components** - Use function components with hooks
3. **Props Interface** - Define props interface for each component
4. **Default Props** - Provide sensible defaults for optional props
5. **Styling** - Use Tailwind CSS classes for styling

### State Management

- Use custom hooks for shared state logic
- Keep component-local state in `useState`
- Use context for global state when appropriate
- WebSocket hooks for real-time data

### API Integration

API calls are handled through:
- `src/services/api.ts` - REST API client
- `src/services/websocket.ts` - WebSocket client
- `src/hooks/useApi.ts` - React hook for API calls

### Code Quality

Before committing:
```bash
# Run linter and fix issues
npm run lint:fix

# Check formatting
npm run format:check

# Format if needed
npm run format
```

## Build Configuration

The Vite configuration includes:

- **Code Splitting** - Automatic chunk splitting for optimal loading
- **Compression** - Gzip compression for production builds
- **Tree Shaking** - Removes unused code
- **Asset Optimization** - Optimized images and fonts
- **Build Analysis** - Bundle size analysis available

## Deployment

### Production Build

```bash
npm run build
```

The optimized build will be in the `dist/` directory.

### Deployment Options

1. **Static Hosting** (Vercel, Netlify, GitHub Pages)
   - Deploy the `dist/` directory
   - Configure build command: `npm run build`

2. **Docker**
   - Use the included Dockerfile
   - Build and run with Docker Compose

3. **Traditional Server**
   - Build with `npm run build`
   - Serve `dist/` with nginx or similar

## Browser Support

- Chrome (latest)
- Firefox (latest)
- Safari (latest)
- Edge (latest)

## License

MIT

