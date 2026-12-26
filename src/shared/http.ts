import { send, type FetchRequest, type FetchResponse } from './messages.ts';

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

// Only explicit "not found" answers mean the data does not exist. Other 4xx
// responses can be temporary authorization or rate-limit failures.
const NOT_FOUND_STATUSES = [404, 410];
export const isNotFound = (error: unknown) => (
  error instanceof HttpError && NOT_FOUND_STATUSES.includes(error.status)
);

const isSuccessStatus = (status: number) => status >= 200 && status < 300;

type Transport = (request: FetchRequest) => Promise<FetchResponse>;

// Content scripts are bound by the page's CORS, so by default requests go
// through the background worker, which installs its own direct transport.
let transport: Transport = (request) => send({ type: 'fetch', ...request });

export const useTransport = (next: Transport) => {
  transport = next;
};

export const request = async (url: string | URL, init: Partial<Omit<FetchRequest, 'url'>> = {}) => {
  const fetchRequest: FetchRequest = { url: String(url), method: 'GET', ...init };
  const response = await transport(fetchRequest);
  if (!response.ok) throw new Error(response.message);
  if (!isSuccessStatus(response.status)) {
    throw new HttpError(response.status, fetchRequest.url);
  }
  return { text: response.text, url: response.url };
};

export const parseJson = (text: string, source: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${source} returned an invalid response`);
  }
};
