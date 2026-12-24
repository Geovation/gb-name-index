const blocks = document.querySelectorAll('.language-mermaid')

for (const block of blocks) {
  const code = block.querySelector('code') ?? block
  const [directive, ...lines] = code.textContent.split(/\r?\n/)
  const match = directive.match(/^%%\s*caption:\s*(.+)\s*$/)
  const figure = document.createElement('figure')
  const diagram = document.createElement('div')
  figure.className = 'diagram'
  diagram.className = 'mermaid'
  diagram.textContent = match ? lines.join('\n').trim() : code.textContent

  if (match) {
    diagram.setAttribute('role', 'img')
    diagram.setAttribute('aria-label', match[1])
    const caption = document.createElement('figcaption')
    caption.textContent = match[1]
    figure.append(diagram, caption)
  } else {
    figure.append(diagram)
  }

  const container = block.closest('.highlighter-rouge') ?? block.closest('pre') ?? block
  container.replaceWith(figure)
}

if (blocks.length) {
  const { default: mermaid } = await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs')
  mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    themeVariables: {
      background: '#ffffff',
      fontFamily: '"Lato", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      fontSize: '13px',
      darkMode: false,
      primaryColor: '#ffffff',
      primaryTextColor: '#191100',
      primaryBorderColor: '#92400e',
      lineColor: '#92400e',
      secondaryColor: '#fff7e7',
      secondaryBorderColor: '#92400e',
      secondaryTextColor: '#191100',
      tertiaryColor: '#f8f9fa',
      tertiaryBorderColor: '#e9ecef',
      tertiaryTextColor: '#2c3437',
      clusterBkg: '#f1f3f5',
      clusterBorder: '#e2e8f0',
      edgeLabelBackground: '#ffffff',
      nodeBorder: '#92400e',
      mainBkg: '#ffffff',
      actorBkg: '#ffffff',
      actorBorder: '#92400e',
      actorTextColor: '#191100',
      actorLineColor: '#92400e',
      signalColor: '#92400e',
      signalTextColor: '#191100',
      labelBoxBkgColor: '#fff7e7',
      labelBoxBorderColor: '#e9ecef',
      labelTextColor: '#191100',
      loopTextColor: '#191100'
    },
    flowchart: {
      curve: 'basis',
      nodeSpacing: 40,
      rankSpacing: 45,
      padding: 16,
      useMaxWidth: true,
      htmlLabels: true
    },
    sequence: { actorMargin: 40, messageMargin: 30 }
  })
  await mermaid.run({ querySelector: '.mermaid' })
}