import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { execFileSync } from 'node:child_process'

const pages = [
  {
    path: 'docs/data-builders.md',
    title: 'Data builders',
    description: 'Learn how OS Open Names and Overture Places are combined into the searchable index.',
    navTitle: 'Data',
    navOrder: 2
  },
  {
    path: 'docs/javascript-client.md',
    title: 'JavaScript client',
    description: 'Install and use the JavaScript client to search the index, filter results, and handle errors.',
    navTitle: 'Client',
    navOrder: 3
  },
  {
    path: 'docs/search-harness.md',
    title: 'Search harness',
    description: 'Explore the interactive harness and learn how it uses the public name index.',
    navTitle: 'Harness',
    navOrder: 4
  },
  {
    path: 'docs/testing.md',
    title: 'Tests',
    description: 'Run the JavaScript and Python tests and learn which project behaviors they cover.',
    navTitle: 'Tests',
    navOrder: 5
  },
  {
    path: 'docs/development.md',
    title: 'Develop and run tests',
    description: 'Set up the repository locally and run its tests and builds.',
    navTitle: 'Develop',
    navOrder: 6
  },
  {
    path: 'docs/build-and-size-checks.md',
    title: 'Build and size checks',
    description: 'Understand generated files and check that Pages deployments stay within size limits.',
    navTitle: 'Build and size',
    navOrder: 7
  },
  {
    path: 'docs/automation-and-releases.md',
    title: 'Automation and releases',
    description: 'Learn how CI, data refreshes, Pages publishing, and client releases work.',
    navTitle: 'Automation',
    navOrder: 8
  },
  {
    path: 'docs/technologies-and-licenses.md',
    title: 'Technologies and licenses',
    description: 'Review the libraries, source data, fonts, and licenses used by the project.',
    navTitle: 'Technologies',
    navOrder: 9
  },
  {
    path: 'docs/attribution.md',
    title: 'Attribution',
    description: 'Find the required attribution for the OS Open Names and Overture Places data.',
    navTitle: 'Attribution',
    navOrder: 10
  },
  {
    path: 'docs/license.md',
    title: 'License',
    description: 'Read the license terms for the project code.',
    navTitle: 'License',
    navOrder: 11
  }
]

test('Jekyll source uses GitHub Pages plugins for README and Markdown links', async () => {
  const config = await readFile('_config.yml', 'utf8')
  const packageJson = JSON.parse(await readFile('package.json', 'utf8'))
  const buildScript = await readFile('scripts/build.mjs', 'utf8')

  assert.match(config, /theme:\s*jekyll-theme-cayman/)
  assert.match(config, /jekyll-readme-index/)
  assert.match(config, /jekyll-relative-links/)
  assert.match(config, /remove_originals:\s*true/)
  assert.match(config, /path:\s*README\.md[\s\S]*nav_title:\s*Home[\s\S]*nav_order:\s*1/)
  assert.equal(packageJson.devDependencies.marked, undefined)
  assert.doesNotMatch(buildScript, /build-docs|buildDocumentation/)

  const stylesheet = await readFile('assets/css/style.scss', 'utf8')
  assert.equal((stylesheet.match(/^---$/gm) ?? []).length, 2)
  assert.equal((stylesheet.match(/@import "{{ site\.theme }}";/g) ?? []).length, 1)
  assert.match(stylesheet, /@import "geovation-cayman";/)
  assert.ok(
    stylesheet.indexOf('@import "{{ site.theme }}";') <
      stylesheet.indexOf('@import "geovation-cayman";')
  )
  assert.match(stylesheet, /\.main-content > h1:first-of-type\s*\{\s*display:\s*none/)
  assert.match(stylesheet, /\.site-footer-owner\s*\{\s*display:\s*none/)
  const geovationTheme = await readFile('_sass/geovation-cayman.scss', 'utf8')
  assert.match(geovationTheme, /\$geovation-gold:\s*#f7a70b/)
  assert.match(geovationTheme, /\.page-header\s*\{/)
  assert.match(geovationTheme, /\.geovation-project-nav\s*\{/)
  assert.match(geovationTheme, /\.mermaid,/)
  assert.match(geovationTheme, /background: #fffaf0/)
  assert.match(geovationTheme, /:focus-visible/)

  const head = await readFile('_includes/head-custom.html', 'utf8')
  assert.match(head, /fonts\.googleapis\.com\/css2\?family=Lato/)
  assert.match(head, /jekyll-mermaid\.js/)
  assert.match(head, /docs\.css/)

  const layout = await readFile('_layouts/default.html', 'utf8')
  assert.match(layout, /<main id="content"/)
  assert.match(layout, /{% include geovation-page-menu\.html %}/)
  const pageMenu = await readFile('_includes/geovation-page-menu.html', 'utf8')
  assert.match(pageMenu, /sort: "nav_order"/)
  assert.match(pageMenu, /aria-current="page"/)

  const mermaidScript = await readFile('web/jekyll-mermaid.js', 'utf8')
  assert.match(mermaidScript, /theme: 'base'/)
  assert.doesNotMatch(mermaidScript, /theme: 'neutral'/)
  assert.match(mermaidScript, /primaryBorderColor: '#92400e'/)
  const diagramStyles = await readFile('web/docs.css', 'utf8')
  assert.match(diagramStyles, /\.mermaid svg\s*\{[^}]*min-width:\s*720px/s)
  assert.match(diagramStyles, /\.diagram figcaption::before/)

  const workflow = await readFile('.github/workflows/update-places.yml', 'utf8')
  assert.match(workflow, /actions\/jekyll-build-pages@v1/)
  assert.match(workflow, /- '_sass\/\*\*'/)
  assert.match(workflow, /- '_layouts\/\*\*'/)
  assert.match(workflow, /cp -R _includes _layouts _sass assets docs build\/pages-source/)
  assert.match(workflow, /cp ATTRIBUTION\.md build\/pages-source\/_includes\/attribution\.md/)
  assert.match(workflow, /cp LICENSE build\/pages-source\/_includes\/license\.md/)
  assert.match(workflow, /sudo chown -R "\$\(id -u\):\$\(id -g\)" build\/pages-site/)
  assert.match(workflow, /actions\/cache\/restore@v4/)
  assert.match(workflow, /actions\/cache\/save@v4/)
  assert.match(workflow, /force_index_refresh/)
  assert.match(workflow, /refreshed_at.*2592000/s)
  assert.match(workflow, /rm -rf build\/pages-source build\/pages-site/)
  assert.match(workflow, /retention-days: 1/)
  assert.match(workflow, /actions\/deploy-pages@v4/)

  const gitignore = await readFile('.gitignore', 'utf8')
  assert.match(gitignore, /\nbuild\/\n/)
  assert.match(gitignore, /\ndist\//)

  const attributionPage = await readFile('docs/attribution.md', 'utf8')
  const licensePage = await readFile('docs/license.md', 'utf8')
  assert.match(attributionPage, /{% include attribution\.md %}/)
  assert.match(licensePage, /{% include license\.md %}/)
  assert.doesNotMatch(`${attributionPage}\n${licensePage}`, /include_relative \.\.\//)

  const readme = await readFile('README.md', 'utf8')
  assert.match(readme, /\[search harness\]\(harness\/\)/)
  assert.match(readme, /search-harness\.png/)
  assert.match(readme, /\[Develop and run tests\]\(docs\/development\.md\)/)
  assert.match(readme, /\[Technologies and licenses\]\(docs\/technologies-and-licenses\.md\)/)
  const harnessImage = await readFile('docs/images/search-harness.png')
  assert.deepEqual(
    [...harnessImage.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10]
  )

  for (const page of pages) {
    const markdown = await readFile(page.path, 'utf8')
    const frontMatter = markdown.match(/^---\n([\s\S]*?)\n---/m)?.[1]
    assert.ok(frontMatter, `${page.path} should have a front-matter block`)
    assert.match(frontMatter, /^layout: default$/m)
    assert.match(frontMatter, new RegExp(`^title: ${page.title}$`, 'm'))
    assert.match(frontMatter, new RegExp(`^description: ${page.description.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'))
    assert.match(frontMatter, new RegExp(`^nav_title: ${page.navTitle}$`, 'm'))
    assert.match(frontMatter, new RegExp(`^nav_order: ${page.navOrder}$`, 'm'))
    assert.match(frontMatter, /^published: true$/m)
  }
})

test('every Mermaid diagram declares a caption', async () => {
  const sources = ['README.md', ...pages.map(({ path }) => path)]

  for (const path of sources) {
    const markdown = await readFile(path, 'utf8')
    for (const [, body] of markdown.matchAll(/```mermaid\s*\n([\s\S]*?)```/g)) {
      assert.match(body.split(/\r?\n/, 1)[0], /^%% caption:\s*.+/)
      if (/^\s*(?:flowchart|graph)\b/m.test(body)) {
        const edges = body.match(/-->/g) ?? []
        const annotatedEdges = body.match(/-->\|[^|]+\|/g) ?? []
        assert.equal(annotatedEdges.length, edges.length, `${path} has an unlabeled diagram flow`)
      }
    }
  }
})

test('Catalyst export keeps guides flat and builds a harness against the public index', async () => {
  execFileSync('node', ['scripts/export-catalyst-docs.mjs'], { stdio: 'pipe' })

  const exportDirectory = 'build/catalyst-docs/gb-name-index'
  const entries = await readdir(exportDirectory, { withFileTypes: true })
  const pages = entries.filter(entry => entry.isFile() && entry.name.endsWith('.md'))
  const directories = entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  const index = await readFile(`${exportDirectory}/index.md`, 'utf8')
  const builders = await readFile(`${exportDirectory}/data-builders.md`, 'utf8')
  const harness = await readFile(`${exportDirectory}/harness/index.html`, 'utf8')
  const bundles = await Promise.all(
    (await readdir(`${exportDirectory}/assets`))
      .filter(path => path.endsWith('.js'))
      .map(path => readFile(`${exportDirectory}/assets/${path}`, 'utf8'))
  )

  assert.equal(pages.length, 11)
  assert.deepEqual(directories, ['assets', 'harness'])
  assert.match(index, /has_children: true/)
  assert.match(index, /\[Open the interactive search harness\]\(harness\/\)/)
  assert.match(builders, /parent: "GB Name Index"/)
  assert.match(builders, /\]\(javascript-client\.html\)/)
  assert.match(harness, /\.\.\/assets\//)
  assert.ok(bundles.some(bundle => bundle.includes('https://geovation.github.io/gb-name-index/data')))
  assert.equal(entries.some(entry => entry.name === 'data'), false)
})