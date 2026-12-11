#!/usr/bin/env node
/**
 * API Documentation Generator Script
 *
 * Generates OpenAPI specification files and Swagger UI configuration
 * for the AI Society API.
 */

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAISocietyDocumentGenerator } from '../src/platform/services/http/swagger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Generate documentation files
 */
async function generateDocs() {
  console.log('🚀 Generating API Documentation...\n');

  // Create document generator
  const generator = createAISocietyDocumentGenerator({
    title: 'AI Society API',
    version: '1.0.0',
    description: `# AI Society Multi-Agent System API

## Overview
The AI Society API provides a comprehensive interface for interacting with a multi-agent system. It enables task management, agent communication, artifact handling, workspace operations, and system configuration.

## Authentication
Currently, the API operates without authentication. Future versions will include API key and OAuth2 authentication.

## Base URL
\`\`\`
http://localhost:3000
\`\`\`

## Response Format
All API responses return JSON. Successful responses return HTTP 200 with the requested data. Error responses include an \`error\` field with a descriptive message.

## Rate Limiting
Rate limits may be applied to prevent abuse. Check the \`X-RateLimit-*\` headers in responses.

## WebSocket Support
Real-time events are available through Server-Sent Events (SSE) at \`/api/sse\`.`,
    serverUrl: 'http://localhost:3000',
    contact: {
      name: 'AI Society Team',
      url: 'https://github.com/your-org/agent-society'
    },
    license: {
      name: 'MIT',
      url: 'https://opensource.org/licenses/MIT'
    }
  });

  // Generate OpenAPI spec
  const spec = generator.generateOpenAPISpec();

  // Ensure docs/api directory exists
  const docsDir = join(process.cwd(), 'docs', 'api');
  await mkdir(docsDir, { recursive: true });

  // Write OpenAPI JSON specification
  const jsonPath = join(docsDir, 'openapi.json');
  await writeFile(jsonPath, JSON.stringify(spec, null, 2), 'utf-8');
  console.log('✅ Generated:', jsonPath);

  // Write OpenAPI YAML specification
  const yamlPath = join(docsDir, 'openapi.yaml');
  await writeFile(yamlPath, generator.exportYAML(), 'utf-8');
  console.log('✅ Generated:', yamlPath);

  // Generate Swagger UI HTML
  const swaggerHtmlPath = join(docsDir, 'index.html');
  await writeFile(swaggerHtmlPath, generateSwaggerUIHtml(), 'utf-8');
  console.log('✅ Generated:', swaggerHtmlPath);

  // Generate API examples
  const examplesPath = join(docsDir, 'examples.md');
  await writeFile(examplesPath, generateCodeExamples(), 'utf-8');
  console.log('✅ Generated:', examplesPath);

  // Generate API reference documentation
  const referencePath = join(docsDir, 'REFERENCE.md');
  await writeFile(referencePath, generateApiReference(spec), 'utf-8');
  console.log('✅ Generated:', referencePath);

  console.log('\n✨ Documentation generation complete!\n');
  console.log('To view the interactive documentation:');
  console.log('  1. Start the server: npm run dev');
  console.log('  2. Open: http://localhost:3000/docs/api/index.html\n');
}

/**
 * Generate Swagger UI HTML page
 */
function generateSwaggerUIHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AI Society API Documentation</title>
  <link rel="stylesheet" type="text/css" href="https://unpkg.com/swagger-ui-dist@5.9.0/swagger-ui.css">
  <style>
    html {
      box-sizing: border-box;
      overflow: -moz-scrollbars-vertical;
      overflow-y: scroll;
    }
    *, *:before, *:after {
      box-sizing: inherit;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    }
    .topbar {
      background-color: #1f2937;
      padding: 15px 0;
    }
    .topbar-wrapper {
      max-width: 1460px;
      margin: 0 auto;
      padding: 0 20px;
    }
    .topbar-wrapper .link {
      display: inline-block;
      font-size: 24px;
      font-weight: 700;
      color: #ffffff;
      text-decoration: none;
    }
    .info {
      margin: 40px 0;
    }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="topbar-wrapper">
      <a class="link" href="/">AI Society API Documentation</a>
    </div>
  </div>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.9.0/swagger-ui-bundle.js"></script>
  <script src="https://unpkg.com/swagger-ui-dist@5.9.0/swagger-ui-standalone-preset.js"></script>
  <script>
    window.onload = function() {
      const ui = SwaggerUIBundle({
        url: "./openapi.json",
        dom_id: '#swagger-ui',
        deepLinking: true,
        presets: [
          SwaggerUIBundle.presets.apis,
          SwaggerUIStandalonePreset
        ],
        plugins: [
          SwaggerUIBundle.plugins.DownloadUrl
        ],
        layout: "StandaloneLayout",
        defaultModelsExpandDepth: 1,
        defaultModelExpandDepth: 1,
        docExpansion: "list",
        filter: true,
        tryItOutEnabled: true,
        persistAuthorization: false,
        syntaxHighlight: {
          activate: true,
          theme: "monokai"
        },
        validatorUrl: null,
        displayRequestDuration: true,
        displayOperationId: false,
        supportedSubmitMethods: ['get', 'post', 'put', 'delete', 'patch']
      });
      window.ui = ui;
    };
  </script>
</body>
</html>`;
}

/**
 * Generate code examples in multiple languages
 */
function generateCodeExamples(): string {
  return `# AI Society API - Code Examples

This document provides practical examples for using the AI Society API in various programming languages.

## Table of Contents

- [JavaScript/TypeScript](#javascripttypescript)
- [Python](#python)
- [cURL](#curl)
- [Go](#go)
- [Rust](#rust)

---

## JavaScript/TypeScript

### Using Fetch API

\`\`\`typescript
// Base URL
const API_BASE = 'http://localhost:3000';

// List all tasks
async function getTasks() {
  const response = await fetch(\`\${API_BASE}/api/tasks\`);
  const data = await response.json();
  return data.tasks;
}

// Submit a new task
async function submitTask(prompt: string) {
  const response = await fetch(\`\${API_BASE}/api/submit\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prompt })
  });
  return await response.json();
}

// Get task details
async function getTaskDetails(taskId: string) {
  const response = await fetch(\`\${API_BASE}/api/tasks/\${taskId}\`);
  return await response.json();
}

// Send a message to an agent
async function sendMessage(agentId: string, message: string, taskId?: string) {
  const response = await fetch(\`\${API_BASE}/api/send\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      to: agentId,
      message,
      taskId
    })
  });
  return await response.json();
}

// List all agents
async function getAgents() {
  const response = await fetch(\`\${API_BASE}/api/agents\`);
  const data = await response.json();
  return data.agents;
}

// Get artifacts
async function getArtifacts(taskId?: string) {
  const url = taskId
    ? \`\${API_BASE}/api/artifacts?taskId=\${taskId}\`
    : \`\${API_BASE}/api/artifacts\`;
  const response = await fetch(url);
  const data = await response.json();
  return data.artifacts;
}

// Example usage
async function main() {
  try {
    // List tasks
    const tasks = await getTasks();
    console.log('Tasks:', tasks);

    // Submit a new task
    const result = await submitTask('Create a simple web app');
    console.log('Task submitted:', result);

    // List agents
    const agents = await getAgents();
    console.log('Agents:', agents);
  } catch (error) {
    console.error('Error:', error);
  }
}

main();
\`\`\`

### Using Axios

\`\`\`typescript
import axios from 'axios';

const API_BASE = 'http://localhost:3000';

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json'
  }
});

// List tasks
export async function getTasks() {
  const response = await api.get('/api/tasks');
  return response.data.tasks;
}

// Submit task
export async function submitTask(prompt: string) {
  const response = await api.post('/api/submit', { prompt });
  return response.data;
}

// Cancel task
export async function cancelTask(taskId: string) {
  const response = await api.post(\`/api/tasks/\${taskId}/cancel\`);
  return response.data;
}

// Get agents
export async function getAgents() {
  const response = await api.get('/api/agents');
  return response.data.agents;
}
\`\`\`

---

## Python

### Using Requests

\`\`\`python
import requests
from typing import List, Dict, Optional

API_BASE = 'http://localhost:3000'

def get_tasks() -> List[Dict]:
    """List all tasks."""
    response = requests.get(f'{API_BASE}/api/tasks')
    response.raise_for_status()
    return response.json()['tasks']

def submit_task(prompt: str, task_id: Optional[str] = None) -> Dict:
    """Submit a new task."""
    payload = {'prompt': prompt}
    if task_id:
        payload['taskId'] = task_id

    response = requests.post(
        f'{API_BASE}/api/submit',
        json=payload
    )
    response.raise_for_status()
    return response.json()

def get_task_details(task_id: str) -> Dict:
    """Get task details."""
    response = requests.get(f'{API_BASE}/api/tasks/{task_id}')
    response.raise_for_status()
    return response.json()

def cancel_task(task_id: str) -> Dict:
    """Cancel a task."""
    response = requests.post(f'{API_BASE}/api/tasks/{task_id}/cancel')
    response.raise_for_status()
    return response.json()

def resend_task(task_id: str, additional_prompt: Optional[str] = None) -> Dict:
    """Resend a task with additional context."""
    payload = {}
    if additional_prompt:
        payload['additionalPrompt'] = additional_prompt

    response = requests.post(
        f'{API_BASE}/api/tasks/{task_id}/resend',
        json=payload
    )
    response.raise_for_status()
    return response.json()

def get_agents() -> List[Dict]:
    """List all agents."""
    response = requests.get(f'{API_BASE}/api/agents')
    response.raise_for_status()
    return response.json()['agents']

def send_message(agent_id: str, message: str, task_id: Optional[str] = None) -> Dict:
    """Send a message to an agent."""
    payload = {
        'to': agent_id,
        'message': message
    }
    if task_id:
        payload['taskId'] = task_id

    response = requests.post(
        f'{API_BASE}/api/send',
        json=payload
    )
    response.raise_for_status()
    return response.json()

def get_artifacts(task_id: Optional[str] = None) -> List[Dict]:
    """Get artifacts, optionally filtered by task ID."""
    params = {'taskId': task_id} if task_id else {}
    response = requests.get(f'{API_BASE}/api/artifacts', params=params)
    response.raise_for_status()
    return response.json()['artifacts']

# Example usage
def main():
    try:
        # List tasks
        tasks = get_tasks()
        print(f"Found {len(tasks)} tasks")

        # Submit a new task
        result = submit_task("Create a Python web scraper")
        print(f"Task submitted: {result['taskId']}")

        # List agents
        agents = get_agents()
        print(f"Found {len(agents)} agents")

    except requests.exceptions.RequestException as e:
        print(f"Error: {e}")

if __name__ == '__main__':
    main()
\`\`\`

### Using httpx (Async)

\`\`\`python
import httpx
import asyncio

API_BASE = 'http://localhost:3000'

async def get_tasks():
    async with httpx.AsyncClient() as client:
        response = await client.get(f'{API_BASE}/api/tasks')
        response.raise_for_status()
        return response.json()['tasks']

async def submit_task(prompt: str):
    async with httpx.AsyncClient() as client:
        response = await client.post(
            f'{API_BASE}/api/submit',
            json={'prompt': prompt}
        )
        response.raise_for_status()
        return response.json()

async def main():
    try:
        tasks = await get_tasks()
        print(f"Tasks: {len(tasks)}")

        result = await submit_task("Build a REST API")
        print(f"Created task: {result['taskId']}")
    except httpx.HTTPError as e:
        print(f"Error: {e}")

asyncio.run(main())
\`\`\`

---

## cURL

### Basic Examples

\`\`\`bash
# Set base URL
export API_BASE="http://localhost:3000"

# List all tasks
curl -X GET "$API_BASE/api/tasks"

# Submit a new task
curl -X POST "$API_BASE/api/submit" \\
  -H "Content-Type: application/json" \\
  -d '{"prompt": "Create a todo application"}'

# Get task details
curl -X GET "$API_BASE/api/tasks/TASK_ID"

# Cancel a task
curl -X POST "$API_BASE/api/tasks/TASK_ID/cancel"

# List all agents
curl -X GET "$API_BASE/api/agents"

# Send a message to an agent
curl -X POST "$API_BASE/api/send" \\
  -H "Content-Type: application/json" \\
  -d '{"to": "AGENT_ID", "message": "Hello from CLI"}'

# Get artifacts
curl -X GET "$API_BASE/api/artifacts"

# Get artifacts for a specific task
curl -X GET "$API_BASE/api/artifacts?taskId=TASK_ID"

# Get agent messages
curl -X GET "$API_BASE/api/agent-messages/AGENT_ID"

# Get organization tree
curl -X GET "$API_BASE/api/org/tree"

# Get LLM configuration
curl -X GET "$API_BASE/api/config/llm"

# Save LLM configuration
curl -X POST "$API_BASE/api/config/llm" \\
  -H "Content-Type: application/json" \\
  -d '{
    "baseUrl": "https://api.openai.com/v1",
    "apiKey": "your-api-key",
    "model": "gpt-4"
  }'
\`\`\`

### Advanced Examples

\`\`\`bash
# Submit task and extract task ID
TASK_ID=$(curl -s -X POST "$API_BASE/api/submit" \\
  -H "Content-Type: application/json" \\
  -d '{"prompt": "Build a calculator app"}' \\
  | jq -r '.taskId')

echo "Task ID: $TASK_ID"

# Poll for task completion
while true; do
  STATUS=$(curl -s "$API_BASE/api/tasks/$TASK_ID" | jq -r '.status')
  echo "Status: $STATUS"

  if [ "$STATUS" = "completed" ] || [ "$STATUS" = "terminated" ]; then
    break
  fi

  sleep 2
done

# Get task artifacts
curl -s "$API_BASE/api/artifacts?taskId=$TASK_ID" | jq '.artifacts'

# Download an artifact
curl -X GET "$API_BASE/artifacts/ARTIFACT_ID" --output artifact.txt
\`\`\`

---

## Go

\`\`\`go
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

const APIBase = "http://localhost:3000"

// Task represents a task in the system
type Task struct {
	ID        string \`json:"id"\`
	Name      string \`json:"name"\`
	Status    string \`json:"status"\`
	AgentID   string \`json:"agentId"\`
	AgentName string \`json:"agentName"\`
}

// Agent represents an agent in the system
type Agent struct {
	ID         string \`json:"id"\`
	AgentName  string \`json:"agentName"\`
	RoleID     string \`json:"roleId"\`
	RoleName   string \`json:"roleName"\`
	Status     string \`json:"status"\`
}

// SubmitTaskRequest represents a task submission
type SubmitTaskRequest struct {
	Prompt string \`json:"prompt"\`
	TaskID string \`json:"taskId,omitempty"\`
}

// SendMessageRequest represents a message send request
type SendMessageRequest struct {
	To      string \`json:"to"\`
	Message string \`json:"message"\`
	TaskID  string \`json:"taskId,omitempty"\`
}

func getTasks() ([]Task, error) {
	resp, err := http.Get(APIBase + "/api/tasks")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	var result struct {
		Tasks []Task \`json:"tasks"\`
	}
	err = json.Unmarshal(body, &result)
	return result.Tasks, err
}

func submitTask(prompt string) (map[string]interface{}, error) {
	reqBody, _ := json.Marshal(SubmitTaskRequest{Prompt: prompt})
	resp, err := http.Post(APIBase+"/api/submit", "application/json", bytes.NewBuffer(reqBody))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	var result map[string]interface{}
	err = json.Unmarshal(body, &result)
	return result, err
}

func getAgents() ([]Agent, error) {
	resp, err := http.Get(APIBase + "/api/agents")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	var result struct {
		Agents []Agent \`json:"agents"\`
	}
	err = json.Unmarshal(body, &result)
	return result.Agents, err
}

func sendMessage(agentID, message string) (map[string]interface{}, error) {
	reqBody, _ := json.Marshal(SendMessageRequest{
		To:      agentID,
		Message: message,
	})
	resp, err := http.Post(APIBase+"/api/send", "application/json", bytes.NewBuffer(reqBody))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	var result map[string]interface{}
	err = json.Unmarshal(body, &result)
	return result, err
}

func main() {
	// List tasks
	tasks, err := getTasks()
	if err != nil {
		fmt.Printf("Error: %v\\n", err)
		return
	}
	fmt.Printf("Found %d tasks\\n", len(tasks))

	// Submit a task
	result, err := submitTask("Create a Go web server")
	if err != nil {
		fmt.Printf("Error: %v\\n", err)
		return
	}
	fmt.Printf("Task submitted: %v\\n", result)

	// List agents
	agents, err := getAgents()
	if err != nil {
		fmt.Printf("Error: %v\\n", err)
		return
	}
	fmt.Printf("Found %d agents\\n", len(agents))
}
\`\`\`

---

## Rust

\`\`\`rust
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::error::Error;

const API_BASE: &str = "http://localhost:3000";

#[derive(Debug, Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub name: String,
    pub status: String,
    pub agent_id: String,
    pub agent_name: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Agent {
    pub id: String,
    pub agent_name: String,
    pub role_id: String,
    pub role_name: String,
    pub status: String,
}

#[derive(Debug, Serialize)]
struct SubmitTaskRequest {
    prompt: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    task_id: Option<String>,
}

#[derive(Debug, Serialize)]
struct SendMessageRequest {
    to: String,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    task_id: Option<String>,
}

async fn get_tasks() -> Result<Vec<Task>, Box<dyn Error>> {
    let client = Client::new();
    let response = client.get(&format!("{}/api/tasks", API_BASE))
        .send()
        .await?;

    #[derive(Deserialize)]
    struct TasksResponse {
        tasks: Vec<Task>,
    }

    let data: TasksResponse = response.json().await?;
    Ok(data.tasks)
}

async fn submit_task(prompt: &str) -> Result<serde_json::Value, Box<dyn Error>> {
    let client = Client::new();
    let request = SubmitTaskRequest {
        prompt: prompt.to_string(),
        task_id: None,
    };

    let response = client
        .post(&format!("{}/api/submit", API_BASE))
        .json(&request)
        .send()
        .await?;

    let data: serde_json::Value = response.json().await?;
    Ok(data)
}

async fn get_agents() -> Result<Vec<Agent>, Box<dyn Error>> {
    let client = Client::new();
    let response = client.get(&format!("{}/api/agents", API_BASE))
        .send()
        .await?;

    #[derive(Deserialize)]
    struct AgentsResponse {
        agents: Vec<Agent>,
    }

    let data: AgentsResponse = response.json().await?;
    Ok(data.agents)
}

async fn send_message(
    agent_id: &str,
    message: &str
) -> Result<serde_json::Value, Box<dyn Error>> {
    let client = Client::new();
    let request = SendMessageRequest {
        to: agent_id.to_string(),
        message: message.to_string(),
        task_id: None,
    };

    let response = client
        .post(&format!("{}/api/send", API_BASE))
        .json(&request)
        .send()
        .await?;

    let data: serde_json::Value = response.json().await?;
    Ok(data)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    // List tasks
    let tasks = get_tasks().await?;
    println!("Found {} tasks", tasks.len());

    // Submit a task
    let result = submit_task("Create a REST API with Rust").await?;
    println!("Task submitted: {}", result);

    // List agents
    let agents = get_agents().await?;
    println!("Found {} agents", agents.len());

    Ok(())
}
\`\`\`

---

## WebSocket/Server-Sent Events

### JavaScript (SSE)

\`\`\`javascript
// Connect to SSE endpoint
const eventSource = new EventSource('http://localhost:3000/api/sse');

// Listen for messages
eventSource.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Event:', data);
};

// Handle errors
eventSource.onerror = (error) => {
  console.error('SSE Error:', error);
};

// Close connection when done
// eventSource.close();
\`\`\`

### Python (SSE)

\`\`\`python
import sseclient
import requests

# Connect to SSE endpoint
response = requests.get('http://localhost:3000/api/sse', stream=True)
client = sseclient.SSEClient(response)

# Listen for events
for event in client.events():
    data = event.data
    print(f"Event: {data}")
\`\`\`

---

## Error Handling

All endpoints may return error responses. Always check the HTTP status code and handle errors appropriately.

### Example Error Response

\`\`\`json
{
  "error": "Task not found",
  "detail": "No task exists with the provided ID"
}
\`\`\`

### Common HTTP Status Codes

- \`200 OK\` - Request succeeded
- \`400 Bad Request\` - Invalid request parameters
- \`404 Not Found\` - Resource not found
- \`500 Internal Server Error\` - Server error

---

## Best Practices

1. **Always handle errors**: Check HTTP status codes and handle error responses
2. **Use timeouts**: Set appropriate timeout values for requests
3. **Retry logic**: Implement exponential backoff for transient failures
4. **Rate limiting**: Respect rate limits and implement backoff if needed
5. **Validate responses**: Always validate the structure of API responses

---

## Additional Resources

- [OpenAPI Specification](./openapi.json)
- [Interactive Documentation](./index.html)
- [API Reference](./REFERENCE.md)
`;
}

/**
 * Generate API reference documentation
 */
function generateApiReference(spec: any): string {
  let content = `# AI Society API Reference

Complete reference documentation for all AI Society API endpoints.

## Base URL

\`\`\`
http://localhost:3000
\`\`\`

## Authentication

Currently, no authentication is required. Future versions will support API keys and OAuth2.

---

## Endpoints by Category

`;

  // Group endpoints by tags
  const tags = new Map<string, any[]>();
  for (const [path, pathItem] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(pathItem as any)) {
      if (typeof operation === 'object' && operation.tags) {
        for (const tag of operation.tags) {
          if (!tags.has(tag)) {
            tags.set(tag, []);
          }
          tags.get(tag)!.push({ path, method, operation });
        }
      }
    }
  }

  // Generate documentation for each tag
  for (const [tag, routes] of tags.entries()) {
    content += `\n### ${tag.charAt(0).toUpperCase() + tag.slice(1)}\n\n`;

    for (const route of routes) {
      const { path, method, operation } = route;
      content += `#### ${method.toUpperCase()} ${path}\n\n`;

      if (operation.summary) {
        content += `**${operation.summary}**\n\n`;
      }

      if (operation.description) {
        content += `${operation.description}\n\n`;
      }

      // Parameters
      if (operation.parameters && operation.parameters.length > 0) {
        content += `**Parameters:**\n\n`;
        content += `| Name | Type | In | Required | Description |\n`;
        content += `|------|------|-----|----------|-------------|\n`;

        for (const param of operation.parameters) {
          const required = param.required ? 'Yes' : 'No';
          const description = param.description || '-';
          content += `| ${param.name} | ${param.schema?.type || '-'} | ${param.in} | ${required} | ${description} |\n`;
        }
        content += `\n`;
      }

      // Request body
      if (operation.requestBody) {
        content += `**Request Body:**\n\n`;
        const contentObj = operation.requestBody.content?.['application/json'];
        if (contentObj?.schema) {
          content += `\`\`\`json\n`;
          content += JSON.stringify(getExampleFromSchema(contentObj.schema), null, 2);
          content += `\n\`\`\`\n\n`;
        }
      }

      // Responses
      content += `**Responses:**\n\n`;
      for (const [status, response] of Object.entries(operation.responses)) {
        const desc = typeof response === 'string' ? response : response.description;
        content += `- **${status}**: ${desc}\n`;
      }
      content += `\n`;

      // Example
      content += `**Example:**\n\n`;
      content += `\`\`\`bash\n`;

      if (method === 'GET') {
        content += `curl -X GET "http://localhost:3000${path}"\n`;
      } else if (method === 'POST') {
        content += `curl -X POST "http://localhost:3000${path}" \\\n`;
        content += `  -H "Content-Type: application/json" \\\n`;
        if (operation.requestBody?.content?.['application/json']?.schema) {
          const example = getExampleFromSchema(operation.requestBody.content['application/json'].schema);
          content += `  -d '${JSON.stringify(example)}'\n`;
        }
      } else if (method === 'DELETE') {
        content += `curl -X DELETE "http://localhost:3000${path}"\n`;
      }

      content += `\`\`\`\n\n`;
      content += `---\n\n`;
    }
  }

  return content;
}

/**
 * Get example from schema (simplified)
 */
function getExampleFromSchema(schema: any): any {
  if (schema.example) {
    return schema.example;
  }

  if (schema.properties) {
    const example: any = {};
    for (const [key, prop] of Object.entries(schema.properties)) {
      const propSchema = prop as any;
      if (propSchema.example) {
        example[key] = propSchema.example;
      } else if (propSchema.type === 'string') {
        example[key] = key;
      } else if (propSchema.type === 'number' || propSchema.type === 'integer') {
        example[key] = 0;
      } else if (propSchema.type === 'boolean') {
        example[key] = true;
      } else if (propSchema.type === 'array') {
        example[key] = [];
      } else if (propSchema.properties) {
        example[key] = getExampleFromSchema(propSchema);
      }
    }
    return example;
  }

  return {};
}

// Run the generator
generateDocs().catch(console.error);
