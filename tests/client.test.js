import assert from 'node:assert/strict'
import test from 'node:test'
import { createNameIndex, dataAttribution, normalize } from '../src/index.js'
import { clientExample, selectedCategoryLabel } from '../web/src/lib/utils.js'

function response (body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json () {
      return body
    }
  }
}

function createFetcher (manifest, shards = {}) {
  const requests = []
  const fetcher = async url => {
    requests.push(url)
    if (url.endsWith('/index.json')) return response(manifest)
    const shard = decodeURIComponent(url.split('/').at(-1).replace(/\.json$/, ''))
    return Object.hasOwn(shards, shard)
      ? response(shards[shard])
      : response(null, 404)
  }
  return { fetcher, requests }
}

const schema = ['name', 'category', 'subtype', 'locality', 'postcodeDistrict', 'region', 'longitude', 'latitude', 'bbox', 'source']
const sources = ['OS Open Names', 'Overture Places']
const dictionaries = {
  categories: ['landform', 'park', 'populatedPlace', 'transportNetwork'],
  subtypes: ['Road'],
  localities: ['Baker Town'],
  postcodeDistricts: [],
  regions: ['Test Region'],
  sources
}

test('normalizes names to lowercase alphanumeric search keys', () => {
  assert.equal(normalize("St John's"), 'stjohns')
  assert.equal(normalize(null), '')
  assert.equal(normalize('Café Straße'), 'cafestrasse')
})

test('finds alternate names without duplicating a place across pages', async () => {
  const aliasSchema = [...schema, 'sourceId', 'canonicalName', 'alternateNames']
  const aliases = ['Cardiff', 'Cardiff City']
  const row = name => [name, 2, null, null, null, null, null, null, null, 0, 'id', 'Caerdydd', aliases]
  const { fetcher } = createFetcher(
    { ...dictionaries, schema: aliasSchema, format: 'adaptive-prefix-record-arrays-v5', minimumQueryLength: 3, routes: { car: 'd', card: 'i', cardi: 'f', cardif: 'f', cardiff: '_c' } },
    {
      cardiff_: [row('Cardiff')],
      cardiffc: [row('Cardiff City')],
      cae: [['Caerdydd', 2, null, null, null, null, null, null, null, 0, 'id']]
    }
  )
  const client = createNameIndex({ fetch: fetcher })
  const first = await client.searchPage('Cardiff', { limit: 1 })
  assert.equal(first.results[0].name, 'Caerdydd')
  assert.equal(first.results[0].matchedName, 'Cardiff')
  assert.ok(first.nextCursor)
  const next = await client.searchPage('Cardiff', { limit: 1, cursor: first.nextCursor })
  assert.deepEqual(next.results, [])
  assert.equal(next.nextCursor, null)
  assert.equal((await client.search('Cardiff City'))[0].matchedName, 'Cardiff City')
  assert.equal((await client.search('Caerdydd'))[0].name, 'Caerdydd')
})

test('does not return an alternate when its canonical name matches the same prefix', async () => {
  const aliasSchema = [...schema, 'sourceId', 'canonicalName', 'alternateNames']
  const { fetcher } = createFetcher(
    { ...dictionaries, schema: aliasSchema, format: 'adaptive-prefix-record-arrays-v5', minimumQueryLength: 3, routes: {} },
    { car: [
      ['Cardiff', 2, null, null, null, null, null, null, null, 0, 'id'],
      ['Cardiff City', 2, null, null, null, null, null, null, null, 0, 'id', 'Cardiff', ['Cardiff City']]
    ] }
  )
  const client = createNameIndex({ fetch: fetcher })
  assert.deepEqual((await client.searchPage('car')).results.map(record => record.name), ['Cardiff'])
  assert.equal((await client.search('cardiff city'))[0].matchedName, 'Cardiff City')
})

test('labels selected categories from their active sources', () => {
  const sources = ['OS Open Names', 'Overture Places']
  const categoriesBySource = {
    'OS Open Names': ['park'],
    'Overture Places': ['park', 'historic_site']
  }
  const labelsBySource = {
    'Overture Places': { park: 'Parks and recreation', historic_site: 'Historic site' }
  }

  assert.equal(
    selectedCategoryLabel('park', sources, categoriesBySource, labelsBySource),
    'Parks and recreation'
  )
  assert.equal(
    selectedCategoryLabel('historic_site', sources, categoriesBySource, labelsBySource),
    'Historic site'
  )
  assert.equal(
    selectedCategoryLabel('unmapped_type', sources, categoriesBySource),
    'unmapped type'
  )
})

test('generates a client example using the chosen filters and priorities', () => {
  const example = clientExample(['Overture Places', 'OS Open Names'], ['park', 'landform'], 'https://example.test/data')
  assert.match(example, /"baseUrl": "https:\/\/example\.test\/data"/)
  assert.match(example, /"sourcePriority": \[\n    "Overture Places",\n    "OS Open Names"/)
  assert.match(example, /"categoryPriority": \[\n    "park",\n    "landform"/)
  assert.match(example, /"categories": \[\n    "park",\n    "landform"/)
  assert.match(example, /index\.searchPage/)
  assert.doesNotMatch(clientExample(['OS Open Names'], []), /"categories":/)
})

test('routes prefix searches and ranks exact names before configured sources', async () => {
  const { fetcher, requests } = createFetcher(
    { ...dictionaries, schema, sources, minimumQueryLength: 3, routes: {}, truncated: {} },
    {
      bak: [
        ['Baker Street', 3, 0, 0, null, 0, null, null, null, 0],
        ['Baker Street', 1, null, 0, null, 0, null, null, [-0.1, 51.4, -0.099, 51.401], 1],
        ['Baker', 2, null, 0, null, 0, null, null, null, 0]
      ]
    }
  )
  const client = createNameIndex({ baseUrl: 'https://example.test/data/', fetch: fetcher })

  const results = await client.search('bak')

  assert.deepEqual(results.map(record => record.name), ['Baker', 'Baker Street', 'Baker Street'])
  assert.deepEqual(Object.keys(results[0]), ['name', 'category', 'locality', 'region', 'source'])
  assert.equal(results[1].source, 'OS Open Names')
  assert.deepEqual(results[2].bbox, [-0.1, 51.4, -0.099, 51.401])
  assert.equal(requests.length, 2)
  assert.equal(requests[1], 'https://example.test/data/bak.json')
})

test('applies source and category filters and reports truncated shards', async () => {
  const { fetcher } = createFetcher(
    {
      schema,
      ...dictionaries,
      minimumQueryLength: 3,
      routes: {},
      truncated: { bak: 51 }
    },
    { bak: [
      ['Baker Park', 1, null, 0, null, 0, null, null, null, 1],
      ['Baker Hill', 0, null, 0, null, 0, null, null, null, 0]
    ] }
  )
  const client = createNameIndex({ fetch: fetcher })

  const results = await client.search('bake', {
    sources: ['Overture Places'],
    categories: ['park']
  })

  assert.equal(results.length, 1)
  assert.equal(results[0].name, 'Baker Park')
  assert.equal(results[0].category, 'park')
  assert.equal(results.moreAvailable, true)
})

test('collects a bounded preview from a routed prefix', async () => {
  const { fetcher } = createFetcher(
    {
      schema,
      ...dictionaries,
      minimumQueryLength: 3,
      routes: { bak: 'er' },
      truncated: {}
    },
    {
      bake: [['Baker Street', 3, 0, 0, null, 0, null, null, null, 0]],
      bakr: [['Bakery Lane', 3, 0, 0, null, 0, null, null, null, 0]]
    }
  )
  const client = createNameIndex({ fetch: fetcher })

  const results = await client.search('bak', { previewLimit: 1 })

  assert.equal(results.length, 1)
  assert.equal(results.moreAvailable, true)
})

test('prioritizes exact-name shards over numbered prefixes in previews', async () => {
  const { fetcher, requests } = createFetcher(
    {
      schema,
      ...dictionaries,
      minimumQueryLength: 3,
      routes: { lon: 'd', lond: 'o', londo: 'n', london: '1_2' },
      truncated: {}
    },
    {
      london_: [
        ['London', 2, null, 0, null, 0, null, null, null, 1],
        ['London', 2, null, 0, null, 0, null, null, null, 0]
      ],
      london1: [['London 1', 3, 0, 0, null, 0, null, null, null, 0]],
      london2: [['London 2', 3, 0, 0, null, 0, null, null, null, 0]]
    }
  )
  const client = createNameIndex({ baseUrl: 'https://example.test/data', fetch: fetcher })

  const preview = await client.search('London', { previewLimit: 1 })

  assert.deepEqual(preview.map(record => record.name), ['London', 'London'])
  assert.deepEqual(preview.map(record => record.source), sources)
  assert.equal(preview.moreAvailable, true)
  assert.deepEqual(requests, [
    'https://example.test/data/index.json',
    'https://example.test/data/london_.json'
  ])

  const complete = await client.search('London', { previewLimit: 10 })

  assert.deepEqual(complete.map(record => record.name), ['London', 'London', 'London 1', 'London 2'])
  assert.equal(complete.moreAvailable, false)
  assert.deepEqual(requests.slice(2), [
    'https://example.test/data/london1.json',
    'https://example.test/data/london2.json'
  ])
})

test('keeps numbered descendant order when a branch has no exact-name shard', async () => {
  const { fetcher, requests } = createFetcher(
    {
      schema,
      ...dictionaries,
      minimumQueryLength: 3,
      routes: { bri: 's', bris: 't', brist: 'o', bristo: 'l', bristol: '21' },
      truncated: {}
    },
    {
      bristol1: [['Bristol 1', 2, null, 0, null, 0, null, null, null, 0]],
      bristol2: [['Bristol 2', 2, null, 0, null, 0, null, null, null, 0]]
    }
  )
  const client = createNameIndex({ baseUrl: 'https://example.test/data', fetch: fetcher })

  const results = await client.search('Bristol', { previewLimit: 1 })

  assert.deepEqual(results.map(record => record.name), ['Bristol 1'])
  assert.equal(results.moreAvailable, true)
  assert.equal(requests[1], 'https://example.test/data/bristol1.json')
})

test('continues branch previews until the requested filtered matches are found', async () => {
  const { fetcher } = createFetcher(
    { ...dictionaries, schema, minimumQueryLength: 3, routes: { bak: 'er' } },
    {
      bake: [['Baker Road', 3, 0, 0, null, 0, null, null, null, 0]],
      bakr: [['Bakery Park', 1, null, 0, null, 0, null, null, null, 1]]
    }
  )
  const client = createNameIndex({ fetch: fetcher })

  const results = await client.search('bak', { previewLimit: 1, categories: ['park'] })

  assert.deepEqual(results.map(record => record.name), ['Bakery Park'])
  assert.equal(results.moreAvailable, false)
})

test('pages through exact-name overflow and remaining shards without losing records', async () => {
  const { fetcher } = createFetcher(
    {
      ...dictionaries,
      schema,
      minimumQueryLength: 3,
      format: 'adaptive-prefix-record-arrays-v5',
      routes: { foo: '1_' },
      overflow: { foo_: 1 },
      truncated: { foo_: 3 }
    },
    {
      foo_: [
        ['Foo', 2, null, 'A', null, 0, null, null, null, 0],
        ['Foo', 2, null, 'B', null, 0, null, null, null, 0]
      ],
      'foo_~1': [['Foo', 2, null, 'C', null, 0, null, null, null, 0]],
      foo1: [['Foo 1', 1, null, 'D', null, 0, null, null, null, 1]]
    }
  )
  const client = createNameIndex({ fetch: fetcher })
  const first = await client.searchPage('foo', { limit: 2 })
  const second = await client.searchPage('foo', { limit: 2, cursor: first.nextCursor })

  assert.deepEqual([...first.results, ...second.results].map(record => record.locality), ['A', 'B', 'C', 'D'])
  assert.equal(first.moreAvailable, true)
  assert.equal(second.moreAvailable, false)
  assert.equal(second.nextCursor, null)
  assert.equal(second.incomplete, false)
})

test('applies the page limit within a single large leaf shard', async () => {
  const { fetcher } = createFetcher(
    { ...dictionaries, schema, minimumQueryLength: 3, routes: {} },
    { bak: Array.from({ length: 5 }, (_, index) => [`Baker ${index}`, 1, null, 0, null, 0, null, null, null, 0]) }
  )
  const client = createNameIndex({ fetch: fetcher })
  const first = await client.searchPage('baker', { limit: 2 })
  const second = await client.searchPage('baker', { limit: 2, cursor: first.nextCursor })
  const third = await client.searchPage('baker', { limit: 2, cursor: second.nextCursor })

  assert.deepEqual([first.results.length, second.results.length, third.results.length], [2, 2, 1])
  assert.deepEqual([...first.results, ...second.results, ...third.results].map(record => record.name),
    ['Baker 0', 'Baker 1', 'Baker 2', 'Baker 3', 'Baker 4'])
  assert.equal(third.moreAvailable, false)
})

test('pages filtered results with a bounded shard budget', async () => {
  const { fetcher } = createFetcher(
    { ...dictionaries, schema, minimumQueryLength: 3, routes: { bak: 'er' } },
    {
      bake: [['Baker Road', 3, 0, 0, null, 0, null, null, null, 0]],
      bakr: [['Bakery Park', 1, null, 0, null, 0, null, null, null, 1]]
    }
  )
  const client = createNameIndex({ fetch: fetcher })
  const options = { limit: 1, maxShards: 1, categories: ['park'] }
  const first = await client.searchPage('bak', options)
  const second = await client.searchPage('bak', { ...options, cursor: first.nextCursor })

  assert.deepEqual(first.results, [])
  assert.equal(first.moreAvailable, true)
  assert.deepEqual(second.results.map(record => record.name), ['Bakery Park'])
  assert.equal(second.moreAvailable, false)
  await assert.rejects(client.searchPage('different', { ...options, cursor: first.nextCursor }), /Invalid search cursor/)
})

test('reports permanently truncated legacy shards', async () => {
  const { fetcher } = createFetcher(
    { ...dictionaries, schema, minimumQueryLength: 3, routes: { foo: '_1' }, truncated: { foo_: 80 } },
    {
      foo_: [['Foo', 2, null, 0, null, 0, null, null, null, 0]],
      foo1: [['Foo 1', 2, null, 0, null, 0, null, null, null, 0]]
    }
  )
  const client = createNameIndex({ fetch: fetcher })
  const preview = await client.search('foo', { previewLimit: 10 })
  const page = await client.searchPage('foo')
  assert.equal(preview.moreAvailable, true)
  assert.equal(page.moreAvailable, true)
  assert.equal(page.nextCursor, null)
  assert.equal(page.incomplete, true)
})

test('uses the normalization belonging to each index format', async () => {
  for (const [format, shard] of [['adaptive-prefix-record-arrays-v4', 'caf'], ['adaptive-prefix-record-arrays-v5', 'cafe']]) {
    const { fetcher } = createFetcher(
      { ...dictionaries, schema, minimumQueryLength: 3, format, routes: shard === 'cafe' ? { caf: 'e' } : {} },
      { [shard]: [['Café', 1, null, 0, null, 0, null, null, null, 1]] }
    )
    const client = createNameIndex({ fetch: fetcher })
    assert.deepEqual((await client.searchPage('Café')).results.map(record => record.name), ['Café'])
  }
})

test('aborting one caller does not cancel another caller sharing an index', async () => {
  const manifest = { ...dictionaries, schema, minimumQueryLength: 3, routes: {} }
  const fetcher = (url, { signal }) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(response(manifest)), 10)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    }, { once: true })
  })
  const client = createNameIndex({ fetch: fetcher })
  const controller = new AbortController()
  const first = client.metadata({ signal: controller.signal })
  const second = client.metadata()
  controller.abort()

  await assert.rejects(first, { name: 'AbortError' })
  assert.equal(await second, manifest)
})

test('rejects a missing shard named by the manifest', async () => {
  const { fetcher } = createFetcher(
    { ...dictionaries, schema, minimumQueryLength: 3, routes: { bak: 'e' } }
  )
  const client = createNameIndex({ fetch: fetcher })

  await assert.rejects(client.searchPage('bak'), /Could not load prefix bake: 404/)
})

test('clearing the cache does not let an old request repopulate it', async () => {
  let resolveFirst
  let calls = 0
  const firstManifest = { release: 'old' }
  const secondManifest = { release: 'new' }
  const fetcher = () => {
    calls++
    if (calls === 1) return new Promise(resolve => { resolveFirst = resolve })
    return Promise.resolve(response(secondManifest))
  }
  const client = createNameIndex({ fetch: fetcher })
  const pending = client.metadata()
  client.clearCache()
  assert.equal(await client.metadata(), secondManifest)
  resolveFirst(response(firstManifest))
  assert.equal(await pending, firstManifest)
  assert.equal(await client.metadata(), secondManifest)
})

test('exports source attribution and avoids shard requests for short queries', async () => {
  const { fetcher, requests } = createFetcher({ ...dictionaries, schema, minimumQueryLength: 3, routes: {} })
  const client = createNameIndex({ fetch: fetcher })

  const results = await client.search('ba')

  assert.equal(results.length, 0)
  assert.equal(requests.length, 1)
  assert.match(dataAttribution.osOpenNames, /Crown copyright.*Ordnance Survey \d{4}/)
  assert.match(dataAttribution.overtureAttribution, /overturemaps\.org/)
  assert.match(dataAttribution.overtureLicense, /Apache-2\.0/)
})

test('clearCache causes the manifest to be fetched again', async () => {
  const { fetcher, requests } = createFetcher({
    ...dictionaries,
    schema,
    minimumQueryLength: 3,
    routes: {}
  })
  const client = createNameIndex({ fetch: fetcher })

  await client.metadata()
  client.clearCache()
  await client.metadata()

  assert.equal(requests.filter(url => url.endsWith('/index.json')).length, 2)
})