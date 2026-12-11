import { Button } from '../components/Button';

export function Home() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <div className="container mx-auto px-4 py-16">
        <div className="text-center">
          <h1 className="text-5xl font-bold text-gray-900 mb-4">
            Agent Society
          </h1>
          <p className="text-xl text-gray-600 mb-8">
            Modern platform for managing AI agents and conversations
          </p>
          <div className="flex gap-4 justify-center">
            <Button size="lg">Get Started</Button>
            <Button variant="secondary" size="lg">
              Learn More
            </Button>
          </div>
        </div>

        <div className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="bg-white p-6 rounded-lg shadow-md">
            <h3 className="text-xl font-semibold mb-2">Agent Management</h3>
            <p className="text-gray-600">
              Create, configure, and manage your AI agents with ease
            </p>
          </div>
          <div className="bg-white p-6 rounded-lg shadow-md">
            <h3 className="text-xl font-semibold mb-2">Real-time Chat</h3>
            <p className="text-gray-600">
              Interact with your agents through a modern chat interface
            </p>
          </div>
          <div className="bg-white p-6 rounded-lg shadow-md">
            <h3 className="text-xl font-semibold mb-2">Task Tracking</h3>
            <p className="text-gray-600">
              Monitor and manage tasks assigned to your agents
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
