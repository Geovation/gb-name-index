import assert from 'node:assert/strict'
import test from 'node:test'
import { createNameIndex, dataAttribution, normalize } from '../src/index.js'
import { selectedCategoryLabel } from '../web/src/lib/utils.js'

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