import { URLS } from '../shared/config.ts';
import { parseJson, request } from '../shared/http.ts';
import { WIKIDATA_PROPERTIES } from './wikidata-properties.ts';

type Binding = Record<string, { value?: string } | undefined>;
type SparqlResponse = { results?: { bindings?: Binding[] } };

const PROPERTY_FORMAT = /^P\d+$/;

export const readBindings = (json: unknown) => (json as SparqlResponse)?.results?.bindings ?? [];

const querySparql = async (query: string) => {
  const { text } = await request(URLS.wikidataSparql, {
    method: 'POST',
    headers: {
      Accept: 'application/sparql-results+json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ query, format: 'json' }).toString(),
  });
  return readBindings(parseJson(text, 'Wikidata'));
};

const sparqlString = (value: string) => JSON.stringify(value);

export const readKinopoiskIds = (bindings: Binding[]) => {
  const ids = new Map<string, string>();
  for (const { imdb, kinopoisk } of bindings) {
    if (imdb?.value && kinopoisk?.value) ids.set(imdb.value, kinopoisk.value);
  }
  return ids;
};

export const fetchKinopoiskIds = async (imdbIds: readonly string[]) => readKinopoiskIds(await querySparql(`
  SELECT ?imdb ?kinopoisk WHERE {
    VALUES ?imdb { ${imdbIds.map(sparqlString).join(' ')} }
    ?item wdt:${WIKIDATA_PROPERTIES.imdb} ?imdb; wdt:${WIKIDATA_PROPERTIES.kinopoisk} ?kinopoisk.
  }
`));

// Wikidata keeps IMDb ids of people (nm…) and companies (co…) as well.
const isImdbTitleId = (imdbId: string | undefined) => imdbId?.startsWith('tt');

// Resolves to null when Wikidata has no single answer.
export const resolveImdbId = async (wikidataProperty: string, catalogId: string) => {
  if (!PROPERTY_FORMAT.test(wikidataProperty)) throw new Error(`Invalid Wikidata property: ${wikidataProperty}`);
  const imdbIds = new Set((await querySparql(`
    SELECT ?imdb WHERE { ?item wdt:${wikidataProperty} ${sparqlString(catalogId)}; wdt:${WIKIDATA_PROPERTIES.imdb} ?imdb. }
  `)).map(({ imdb }) => imdb?.value).filter(isImdbTitleId));
  return imdbIds.size === 1 ? [...imdbIds][0]! : null;
};
