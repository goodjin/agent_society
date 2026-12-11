/**
 * Test HTTP Client
 *
 * Provides a test HTTP client for integration testing.
 */

/**
 * HTTP method types
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD' | 'OPTIONS';

/**
 * Request options
 */
export interface RequestOptions {
  headers?: Record<string, string>;
  body?: unknown;
  timeout?: number;
}

/**
 * Response interface
 */
export interface TestResponse<T = unknown> {
  status: number;
  statusText: string;
  headers: Headers;
  data: T;
  ok: boolean;
  redirected: boolean;
  url: string;
}

/**
 * Test HTTP client
 */
export class TestClient {
  private baseURL: string;
  private defaultHeaders: Record<string, string>;
  private defaultTimeout: number;

  constructor(baseURL: string, defaultTimeout: number = 5000) {
    this.baseURL = baseURL;
    this.defaultHeaders = {
      'Content-Type': 'application/json',
    };
    this.defaultTimeout = defaultTimeout;
  }

  /**
   * Set a default header
   */
  setDefaultHeader(key: string, value: string): void {
    this.defaultHeaders[key] = value;
  }

  /**
   * Remove a default header
   */
  removeDefaultHeader(key: string): void {
    delete this.defaultHeaders[key];
  }

  /**
   * Set the authorization header
   */
  setAuth(token: string, type: 'Bearer' | 'Basic' = 'Bearer'): void {
    this.setDefaultHeader('Authorization', `${type} ${token}`);
  }

  /**
   * Clear the authorization header
   */
  clearAuth(): void {
    this.removeDefaultHeader('Authorization');
  }

  /**
   * Make an HTTP request
   */
  async request<T>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {}
  ): Promise<TestResponse<T>> {
    const url = `${this.baseURL}${path}`;
    const headers = { ...this.defaultHeaders, ...options.headers };

    const requestInit: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(options.timeout ?? this.defaultTimeout),
    };

    if (options.body !== undefined) {
      requestInit.body = JSON.stringify(options.body);
    }

    const response = await fetch(url, requestInit);

    let data: T;
    const contentType = response.headers.get('Content-Type');

    if (contentType?.includes('application/json')) {
      data = (await response.json()) as T;
    } else {
      data = (await response.text()) as T;
    }

    return {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
      data,
      ok: response.ok,
      redirected: response.redirected,
      url: response.url,
    };
  }

  /**
   * Make a GET request
   */
  async get<T>(path: string, options?: RequestOptions): Promise<TestResponse<T>> {
    return this.request<T>('GET', path, options);
  }

  /**
   * Make a POST request
   */
  async post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<TestResponse<T>> {
    return this.request<T>('POST', path, { ...options, body });
  }

  /**
   * Make a PUT request
   */
  async put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<TestResponse<T>> {
    return this.request<T>('PUT', path, { ...options, body });
  }

  /**
   * Make a DELETE request
   */
  async delete<T>(path: string, options?: RequestOptions): Promise<TestResponse<T>> {
    return this.request<T>('DELETE', path, options);
  }

  /**
   * Make a PATCH request
   */
  async patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<TestResponse<T>> {
    return this.request<T>('PATCH', path, { ...options, body });
  }

  /**
   * Make a HEAD request
   */
  async head(path: string, options?: RequestOptions): Promise<TestResponse> {
    return this.request('HEAD', path, options);
  }

  /**
   * Make an OPTIONS request
   */
  async options(path: string, options?: RequestOptions): Promise<TestResponse> {
    return this.request('OPTIONS', path, options);
  }
}

/**
 * Test client builder
 */
export class TestClientBuilder {
  private baseURL: string = '';
  private defaultTimeout: number = 5000;
  private defaultHeaders: Record<string, string> = {};

  withBaseURL(baseURL: string): this {
    this.baseURL = baseURL;
    return this;
  }

  withDefaultTimeout(timeout: number): this {
    this.defaultTimeout = timeout;
    return this;
  }

  withDefaultHeader(key: string, value: string): this {
    this.defaultHeaders[key] = value;
    return this;
  }

  withAuth(token: string, type: 'Bearer' | 'Basic' = 'Bearer'): this {
    this.defaultHeaders['Authorization'] = `${type} ${token}`;
    return this;
  }

  build(): TestClient {
    const client = new TestClient(this.baseURL, this.defaultTimeout);

    for (const [key, value] of Object.entries(this.defaultHeaders)) {
      client.setDefaultHeader(key, value);
    }

    return client;
  }
}

/**
 * Helper function to create a test client
 */
export function createTestClient(baseURL: string, timeout?: number): TestClient {
  return new TestClient(baseURL, timeout);
}

/**
 * Helper function to run a test with a client
 */
export async function withTestClient<T>(
  baseURL: string,
  fn: (client: TestClient) => T | Promise<T>
): Promise<T> {
  const client = new TestClient(baseURL);

  try {
    return await fn(client);
  } finally {
    // Client cleanup (if needed)
  }
}

/**
 * Assertion helpers for test responses
 */
export class ResponseAssertions {
  /**
   * Assert response is OK
   */
  static async assertOk(response: TestResponse): Promise<void> {
    if (!response.ok) {
      throw new Error(
        `Expected response to be OK, but got status ${response.status}: ${response.statusText}`
      );
    }
  }

  /**
   * Assert response has specific status
   */
  static assertStatus(response: TestResponse, expectedStatus: number): void {
    if (response.status !== expectedStatus) {
      throw new Error(
        `Expected status ${expectedStatus}, but got ${response.status}`
      );
    }
  }

  /**
   * Assert response contains specific header
   */
  static assertHasHeader(response: TestResponse, header: string): void {
    if (!response.headers.has(header)) {
      throw new Error(`Expected header "${header}" to be present`);
    }
  }

  /**
   * Assert response header has specific value
   */
  static assertHeaderValue(
    response: TestResponse,
    header: string,
    expectedValue: string
  ): void {
    const actualValue = response.headers.get(header);

    if (actualValue !== expectedValue) {
      throw new Error(
        `Expected header "${header}" to be "${expectedValue}", but got "${actualValue}"`
      );
    }
  }

  /**
   * Assert response data matches expected data
   */
  static assertData<T>(response: TestResponse<T>, expectedData: T): void {
    if (JSON.stringify(response.data) !== JSON.stringify(expectedData)) {
      throw new Error(
        `Expected data to match, but got:\nExpected: ${JSON.stringify(expectedData)}\nActual: ${JSON.stringify(response.data)}`
      );
    }
  }

  /**
   * Assert response data contains a specific property
   */
  static assertHasProperty(response: TestResponse, property: string): void {
    if (typeof response.data !== 'object' || response.data === null) {
      throw new Error(`Response data is not an object`);
    }

    if (!(property in response.data)) {
      throw new Error(`Expected response data to have property "${property}"`);
    }
  }

  /**
   * Assert response data property has specific value
   */
  static assertPropertyValue<T>(
    response: TestResponse<Record<string, T>>,
    property: string,
    expectedValue: T
  ): void {
    if (typeof response.data !== 'object' || response.data === null) {
      throw new Error(`Response data is not an object`);
    }

    const actualValue = response.data[property];

    if (actualValue !== expectedValue) {
      throw new Error(
        `Expected property "${property}" to be ${JSON.stringify(expectedValue)}, but got ${JSON.stringify(actualValue)}`
      );
    }
  }
}

/**
 * Fluent API for response assertions
 */
export class FluentResponseAssertions {
  constructor(private response: TestResponse) {}

  ok(): this {
    ResponseAssertions.assertOk(this.response);
    return this;
  }

  status(expectedStatus: number): this {
    ResponseAssertions.assertStatus(this.response, expectedStatus);
    return this;
  }

  hasHeader(header: string): this {
    ResponseAssertions.assertHasHeader(this.response, header);
    return this;
  }

  headerValue(header: string, expectedValue: string): this {
    ResponseAssertions.assertHeaderValue(this.response, header, expectedValue);
    return this;
  }

  data<T>(expectedData: T): this {
    ResponseAssertions.assertData(this.response, expectedData);
    return this;
  }

  hasProperty(property: string): this {
    ResponseAssertions.assertHasProperty(this.response, property);
    return this;
  }

  propertyValue<T>(property: string, expectedValue: T): this {
    ResponseAssertions.assertPropertyValue(this.response, property, expectedValue);
    return this;
  }
}

/**
 * Create fluent assertions for a response
 */
export function expectResponse(response: TestResponse): FluentResponseAssertions {
  return new FluentResponseAssertions(response);
}
