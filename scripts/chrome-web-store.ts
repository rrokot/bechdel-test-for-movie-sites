// Chrome Web Store API v2 upload flow used by scripts/publish.ts. Credentials
// come from the environment; see docs/releasing.md.

const POLL_INTERVAL_MS = 5_000;
const MAX_POLL_ATTEMPTS = 60;
const API_ORIGIN = 'https://chromewebstore.googleapis.com';
const ACCEPTED_SUBMISSION_STATES = ['PENDING_REVIEW', 'STAGED', 'PUBLISHED'];

type UploadState = 'SUCCEEDED' | 'IN_PROGRESS' | 'FAILED' | 'NOT_FOUND' | 'UPLOAD_STATE_UNSPECIFIED';

const requireEnv = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const callStoreApi = async <T>(action: string, path: string, init: RequestInit): Promise<T> => {
  const response = await fetch(`${API_ORIGIN}${path}`, init);
  if (!response.ok) throw new Error(`${action} failed: HTTP ${response.status} ${await response.text()}`);
  return response.json() as Promise<T>;
};

const pollUntil = async <T>(read: () => Promise<T>, isDone: (value: T) => boolean) => {
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
    const value = await read();
    if (isDone(value)) return value;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`Gave up waiting after ${MAX_POLL_ATTEMPTS} attempts`);
};

// Authenticated with a short-lived access token of a service account, issued in
// CI through Workload Identity Federation.
export const publishToChromeWebStore = async (archive: Uint8Array<ArrayBuffer>) => {
  const itemPath = `publishers/${requireEnv('CWS_PUBLISHER_ID')}/items/${requireEnv('CWS_ITEM_ID')}`;
  const authHeaders = { Authorization: `Bearer ${requireEnv('CWS_ACCESS_TOKEN')}` };

  const upload = await callStoreApi<{ uploadState: UploadState; crxVersion?: string }>(
    'Chrome upload',
    `/upload/v2/${itemPath}:upload`,
    { method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/zip' }, body: archive },
  );

  let { uploadState } = upload;
  if (uploadState === 'IN_PROGRESS') {
    ({ lastAsyncUploadState: uploadState } = await pollUntil(
      () => callStoreApi<{ lastAsyncUploadState: UploadState }>(
        'Chrome status',
        `/v2/${itemPath}:fetchStatus`,
        { headers: authHeaders },
      ),
      ({ lastAsyncUploadState }) => lastAsyncUploadState !== 'IN_PROGRESS',
    ));
  }
  if (uploadState !== 'SUCCEEDED') throw new Error(`Chrome upload ended as ${uploadState}`);
  console.log(`Chrome Web Store: uploaded version ${upload.crxVersion ?? '?'}`);

  const submission = await callStoreApi<{ state: string; warningInfo?: unknown }>(
    'Chrome publish',
    `/v2/${itemPath}:publish`,
    {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ publishType: 'DEFAULT_PUBLISH' }),
    },
  );

  if (submission.warningInfo) console.warn('Chrome Web Store warnings:', JSON.stringify(submission.warningInfo));
  if (!ACCEPTED_SUBMISSION_STATES.includes(submission.state)) {
    throw new Error(`Chrome submission ended as ${submission.state}`);
  }
  console.log(`Chrome Web Store: submission is ${submission.state}`);
};
